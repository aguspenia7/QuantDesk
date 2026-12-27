"use client";

import React, { useEffect, useState } from "react";
import { BellPlus, CheckCircle2, Loader2, X } from "lucide-react";
import { formatPrice } from "@/lib/format";

export interface PriceAlertDraft {
  symbol: string;
  market: string;
  displayName: string;
  currentPrice: number;
  currency: "USDT" | "USD" | "ARS";
  suggestedPrice?: number;
  suggestedNote?: string;
}

export function PriceAlertModal({
  draft,
  onClose,
  onCreated,
}: {
  draft: PriceAlertDraft | null;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const [targetPrice, setTargetPrice] = useState("");
  const [direction, setDirection] = useState<"BELOW" | "ABOVE">("BELOW");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!draft) return;
    const initPrice = draft.suggestedPrice ?? draft.currentPrice;
    setTargetPrice(String(Number(initPrice.toFixed(initPrice >= 10 ? 2 : 4))));
    setDirection(initPrice <= draft.currentPrice ? "BELOW" : "ABOVE");
    setNote(draft.suggestedNote ?? "");
    setFeedback(null);
  }, [draft]);

  if (!draft) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(targetPrice);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFeedback({ ok: false, text: "Ingresá un precio objetivo válido." });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/price-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: draft.symbol,
          market: draft.market,
          displayName: draft.displayName,
          direction,
          targetPrice: parsed,
          currency: draft.currency,
          note: note.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || "No se pudo guardar la alerta." });
        return;
      }
      setFeedback({
        ok: true,
        text: `¡Listo! Te avisamos por PC y Telegram cuando ${draft.symbol} ${direction === "BELOW" ? "baje a" : "suba a"} ${formatPrice(parsed, draft.currency)}.`,
      });
      onCreated?.();
      setTimeout(() => onClose(), 1100);
    } catch {
      setFeedback({ ok: false, text: "Error de red creando la alerta." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="surface-card w-full max-w-md overflow-hidden rounded-2xl shadow-2xl"
        style={{ backgroundColor: "var(--bg-card)", color: "var(--text-main)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: "var(--border-main)" }}
        >
          <div className="flex items-center gap-2">
            <BellPlus className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-bold text-main">
              Alerta de Precio · {draft.symbol}
            </h2>
          </div>
          <button onClick={onClose} className="rounded p-1 text-muted hover:text-main">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="surface-subtle flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs">
            <span className="text-muted">Precio actual</span>
            <span className="font-mono font-bold text-main">
              {formatPrice(draft.currentPrice, draft.currency)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection("BELOW")}
              className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                direction === "BELOW"
                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-400"
                  : "surface-subtle text-muted hover:text-main"
              }`}
            >
              ↓ Si baja hasta (Compra)
            </button>
            <button
              type="button"
              onClick={() => setDirection("ABOVE")}
              className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                direction === "ABOVE"
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-400"
                  : "surface-subtle text-muted hover:text-main"
              }`}
            >
              ↑ Si sube hasta (Ruptura/Venta)
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted">
              Precio objetivo ({draft.currency})
            </label>
            <input
              type="number"
              step="any"
              required
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              className="surface-input w-full rounded-xl px-3 py-2 font-mono text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted">
              Nota personal (opcional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej: Zona de compra macro / soporte diario"
              className="surface-input w-full rounded-xl px-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
            />
          </div>

          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                feedback.ok
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-400"
              }`}
            >
              {feedback.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-theme px-4 py-1.5 text-xs font-semibold text-muted hover:text-main"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellPlus className="h-3.5 w-3.5" />}
              Crear Alerta
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
