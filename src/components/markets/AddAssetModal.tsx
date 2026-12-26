"use client";

import React, { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { MarketType } from "@/lib/types";

interface AddAssetModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function AddAssetModal({ open, onClose, onCreated }: AddAssetModalProps) {
  const [market, setMarket] = useState<MarketType>("CRYPTO");
  const [symbol, setSymbol] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [cedearRatio, setCedearRatio] = useState("10");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        market,
        symbol: symbol.trim().toUpperCase(),
      };
      if (displayName.trim()) {
        payload.displayName = displayName.trim();
      }
      if (market === "CEDEAR") {
        const parsedRatio = Number(cedearRatio);
        if (!Number.isFinite(parsedRatio) || parsedRatio <= 0) {
          setError("Ingresá un ratio de conversión válido (mayor a 0).");
          setSubmitting(false);
          return;
        }
        payload.cedearRatio = parsedRatio;
      }

      const res = await fetch("/api/assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo agregar el activo.");
        setSubmitting(false);
        return;
      }

      setSymbol("");
      setDisplayName("");
      await onCreated();
      onClose();
    } catch {
      setError("Error de red al validar el activo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        className="surface-card w-full max-w-md rounded-2xl shadow-2xl"
        style={{ backgroundColor: "var(--bg-card)", color: "var(--text-main)" }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: "var(--border-main)" }}
        >
          <h2 className="text-sm font-bold text-main">Agregar Activo a Watchlist</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-muted hover:text-main"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Market selector */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Mercado</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "CRYPTO", label: "Crypto (USDT)" },
                  { id: "USA", label: "Acción USA" },
                  { id: "CEDEAR", label: "CEDEAR (ARS)" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMarket(opt.id);
                    setError(null);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                    market === opt.id
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                      : "border-zinc-800 bg-[#101013] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Ticker input */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              {market === "CRYPTO"
                ? "Par Binance (ej: AVAXUSDT o DOGE)"
                : market === "USA"
                  ? "Ticker USA (ej: PLTR, NFLX, JPM)"
                  : "Ticker Subyacente USA (ej: V, DIS, BABA)"}
            </label>
            <input
              type="text"
              required
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder={
                market === "CRYPTO" ? "AVAXUSDT" : market === "USA" ? "PLTR" : "DIS"
              }
              className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-sm uppercase text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Optional display name */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Nombre visible (opcional)
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={
                market === "CRYPTO" ? "Avalanche" : market === "USA" ? "Palantir" : "Disney CEDEAR"
              }
              className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* CEDEAR Ratio */}
          {market === "CEDEAR" && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Ratio de Conversión BYMA (ej: 12 para 12:1)
              </label>
              <input
                type="number"
                step="any"
                min="0.1"
                required
                value={cedearRatio}
                onChange={(e) => setCedearRatio(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {submitting ? "Validando..." : "Agregar activo"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
