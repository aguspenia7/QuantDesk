"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { formatCompactVolume, formatPercent, formatPrice, formatTimeAgo } from "@/lib/format";
import { AssetQuote, MarketType } from "@/lib/types";
import { AddAssetModal } from "./AddAssetModal";

type FilterTab = "ALL" | MarketType;

interface LiveMarketTableProps {
  compact?: boolean;
  allowDelete?: boolean;
}

export function LiveMarketTable({ compact = false, allowDelete = false }: LiveMarketTableProps) {
  const { assets, ccl, loading, flashMap, refreshPrices } = useMarketData();
  const [tab, setTab] = useState<FilterTab>("ALL");
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const counts = useMemo(() => {
    return {
      ALL: assets.length,
      CRYPTO: assets.filter((a) => a.market === "CRYPTO").length,
      STOCK_FUTURES: assets.filter((a) => a.market === "STOCK_FUTURES").length,
      USA: assets.filter((a) => a.market === "USA").length,
      CEDEAR: assets.filter((a) => a.market === "CEDEAR").length,
    };
  }, [assets]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter((a) => {
      if (tab !== "ALL" && a.market !== tab) return false;
      if (!q) return true;
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.displayName.toLowerCase().includes(q) ||
        (a.baseSymbol?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [assets, tab, query]);

  const handleDelete = async (asset: AssetQuote) => {
    if (!confirm(`¿Eliminar ${asset.symbol} de la watchlist?`)) return;
    setDeletingId(asset.id);
    try {
      await fetch(`/api/assets/${asset.id}`, { method: "DELETE" });
      await refreshPrices();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="surface-card overflow-hidden rounded-2xl">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "ALL", label: "Todos" },
              { id: "CRYPTO", label: "Crypto" },
              { id: "STOCK_FUTURES", label: "Fut. Acciones" },
              { id: "USA", label: "Acciones USA" },
              { id: "CEDEAR", label: "CEDEARs (ARS)" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                tab === item.id
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/35"
                  : "text-zinc-400 hover:bg-zinc-800/70 hover:text-white"
              }`}
            >
              {item.label}
              <span className="ml-1.5 font-mono text-[10px] opacity-75">{counts[item.id]}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar activo..."
              className="w-44 rounded-full border border-zinc-800 bg-zinc-950/70 py-1.5 pl-9 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-1.5 rounded-full bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Agregar activo</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className={`overflow-x-auto ${compact ? "max-h-[420px] overflow-y-auto" : ""}`}>
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-zinc-800/80 bg-[#101013] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Activo</th>
              <th className="px-3 py-2.5">Mercado</th>
              <th className="px-3 py-2.5 text-right">Precio En Vivo</th>
              <th className="px-3 py-2.5 text-right">Var. 24h</th>
              <th className="hidden px-3 py-2.5 text-right md:table-cell">Detalle / Ratio</th>
              <th className="hidden px-3 py-2.5 text-right lg:table-cell">Vol. 24h / Estado</th>
              <th className="hidden px-4 py-2.5 text-right sm:table-cell">Actualizado</th>
              {allowDelete && <th className="px-3 py-2.5 text-right">Acción</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/50">
            {loading && assets.length === 0 ? (
              Array.from({ length: 6 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  <td colSpan={allowDelete ? 8 : 7} className="px-4 py-3">
                    <div className="h-4 w-full rounded bg-zinc-800/60" />
                  </td>
                </tr>
              ))
            ) : filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={allowDelete ? 8 : 7}
                  className="px-4 py-10 text-center text-zinc-500"
                >
                  No se encontraron activos para el filtro seleccionado.
                </td>
              </tr>
            ) : (
              filtered.map((asset) => {
                const isUp = (asset.change24h ?? 0) >= 0;
                const flash = flashMap[asset.symbol];
                const flashClass =
                  flash?.dir === "up"
                    ? "animate-flash-up"
                    : flash?.dir === "down"
                      ? "animate-flash-down"
                      : "";

                return (
                  <tr
                    key={`${asset.id}-${flash?.seq ?? 0}`}
                    className={`transition-colors hover:bg-zinc-800/35 ${flashClass}`}
                  >
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/markets?symbol=${encodeURIComponent(asset.symbol)}`}
                        className="group flex items-center gap-2"
                        title={`Abrir gráfico técnico de ${asset.symbol}`}
                      >
                        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition group-hover:text-amber-400" />
                        <span className="font-mono font-bold text-zinc-100 transition group-hover:text-amber-300">
                          {asset.market === "CEDEAR"
                            ? asset.symbol.replace(".CEDEAR", "")
                            : asset.symbol}
                        </span>
                        <span className="truncate text-[11px] text-zinc-500">
                          {asset.displayName}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          asset.market === "CRYPTO"
                            ? "bg-violet-500/15 text-violet-300"
                            : asset.market === "USA"
                              ? "bg-teal-500/15 text-teal-300"
                              : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {asset.market}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-zinc-100">
                      {formatPrice(asset.price, asset.currency)}
                      <span className="ml-1 text-[10px] font-normal text-zinc-500">
                        {asset.currency}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                      <span
                        className={`inline-flex items-center justify-end gap-0.5 ${
                          asset.change24h === null
                            ? "text-zinc-500"
                            : isUp
                              ? "text-emerald-400"
                              : "text-rose-400"
                        }`}
                      >
                        {asset.change24h !== null &&
                          (isUp ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowDownRight className="h-3.5 w-3.5" />
                          ))}
                        {formatPercent(asset.change24h)}
                      </span>
                    </td>
                    <td className="hidden px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-zinc-400 md:table-cell">
                      {asset.market === "CEDEAR" ? (
                        <span>
                          USA {formatPrice(asset.underlyingUsdPrice, "USD")}{" "}
                          <span className="text-amber-400/90">({asset.cedearRatio}:1)</span>
                        </span>
                      ) : asset.high24h && asset.low24h ? (
                        <span>
                          L {formatPrice(asset.low24h, asset.currency)} / H{" "}
                          {formatPrice(asset.high24h, asset.currency)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="hidden px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-zinc-400 lg:table-cell">
                      {asset.market === "CRYPTO" ? (
                        <span>Vol {formatCompactVolume(asset.volume24h)}</span>
                      ) : asset.market === "CEDEAR" ? (
                        <span>CCL {ccl ? formatPrice(ccl.venta, "ARS") : "—"}</span>
                      ) : (
                        <span>{asset.marketState || "USA"}</span>
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 text-right font-mono text-[11px] text-zinc-500 sm:table-cell">
                      {formatTimeAgo(asset.updatedAt)}
                    </td>
                    {allowDelete && (
                      <td className="px-3 py-2.5 text-right">
                        <button
                          onClick={() => handleDelete(asset)}
                          disabled={deletingId === asset.id}
                          className="rounded p-1 text-zinc-500 transition hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
                          title="Eliminar activo"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <AddAssetModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={refreshPrices}
      />
    </section>
  );
}
