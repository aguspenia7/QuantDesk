"use client";

import React, { useMemo, useState } from "react";
import { Calculator, ShieldCheck } from "lucide-react";

/**
 * Interactive Position Sizing & Risk Management Calculator
 * Supports both Real Equities / CEDEARs (exact share count) and Bybit Perpetuals (exact margin + leverage).
 */
export function RiskCalculatorCard() {
  const [mode, setMode] = useState<"EQUITY" | "FUTURES">("EQUITY");
  const [capital, setCapital] = useState<number>(2000);
  const [riskPct, setRiskPct] = useState<number>(1.5);
  const [entry, setEntry] = useState<number>(285);
  const [stopLoss, setStopLoss] = useState<number>(268);
  const [leverage, setLeverage] = useState<number>(10);

  const calc = useMemo(() => {
    const riskMoney = capital * (riskPct / 100);
    const stopDist = Math.abs(entry - stopLoss);
    const stopDistPct = entry > 0 ? (stopDist / entry) * 100 : 0;
    if (stopDist <= 0 || entry <= 0 || capital <= 0) {
      return null;
    }
    const units = riskMoney / stopDist;
    const positionNotional = units * entry;
    const marginNeeded = mode === "FUTURES" ? positionNotional / Math.max(1, leverage) : positionNotional;
    const exceedsCapital = marginNeeded > capital;

    return {
      riskMoney,
      stopDistPct,
      units,
      positionNotional,
      marginNeeded,
      exceedsCapital,
    };
  }, [capital, riskPct, entry, stopLoss, leverage, mode]);

  return (
    <section className="surface-card rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-amber-400" />
          <div>
            <h2 className="text-sm font-bold text-main">
              Calculadora de Riesgo &amp; Position Sizing
            </h2>
            <p className="text-[11px] text-muted">
              Calculá exacto cuánto comprar en Acciones/CEDEARs o cuánto margen usar en Bybit sin arriesgar más de tu límite.
            </p>
          </div>
        </div>

        <div className="surface-subtle flex items-center gap-1 rounded-full p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode("EQUITY")}
            className={`rounded-full px-3 py-1 font-semibold transition ${
              mode === "EQUITY" ? "btn-primary" : "text-muted hover:text-main"
            }`}
          >
            Acciones / CEDEARs
          </button>
          <button
            type="button"
            onClick={() => setMode("FUTURES")}
            className={`rounded-full px-3 py-1 font-semibold transition ${
              mode === "FUTURES" ? "btn-primary" : "text-muted hover:text-main"
            }`}
          >
            Futuros Bybit
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div>
          <label className="mb-1 block text-[11px] text-muted">Tu Capital ($)</label>
          <input
            type="number"
            min={1}
            value={capital}
            onChange={(e) => setCapital(Math.max(1, Number(e.target.value) || 0))}
            className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-muted">Riesgo Máx. (%)</label>
          <input
            type="number"
            step="0.25"
            min={0.25}
            max={25}
            value={riskPct}
            onChange={(e) => setRiskPct(Math.max(0.1, Number(e.target.value) || 1))}
            className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-muted">Precio Entrada</label>
          <input
            type="number"
            step="any"
            value={entry}
            onChange={(e) => setEntry(Number(e.target.value) || 0)}
            className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-muted">Stop Loss</label>
          <input
            type="number"
            step="any"
            value={stopLoss}
            onChange={(e) => setStopLoss(Number(e.target.value) || 0)}
            className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>
        {mode === "FUTURES" ? (
          <div>
            <label className="mb-1 block text-[11px] text-muted">Palanca (x)</label>
            <input
              type="number"
              min={1}
              max={50}
              value={leverage}
              onChange={(e) => setLeverage(Math.max(1, Number(e.target.value) || 1))}
              className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
            />
          </div>
        ) : (
          <div className="surface-subtle flex flex-col justify-center rounded-xl px-3 py-2 font-mono text-xs">
            <span className="font-sans text-[10px] text-muted">Distancia al SL</span>
            <span className="font-bold text-rose-400">
              {calc ? `-${calc.stopDistPct.toFixed(2)}%` : "—"}
            </span>
          </div>
        )}
      </div>

      {calc && (
        <div className="surface-subtle mt-4 grid grid-cols-2 gap-3 rounded-xl p-3.5 font-mono text-xs sm:grid-cols-4">
          <div>
            <div className="font-sans text-[10px] text-muted">Pérdida máx. si toca SL</div>
            <div className="mt-0.5 text-sm font-bold text-rose-400">
              -${calc.riskMoney.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-muted">
              {mode === "EQUITY" ? "Cantidad sugerida" : "Tamaño de posición"}
            </div>
            <div className="mt-0.5 text-sm font-bold text-main">
              {mode === "EQUITY"
                ? `${calc.units >= 10 ? calc.units.toFixed(1) : calc.units.toFixed(3)} unid.`
                : `$${calc.positionNotional.toFixed(2)} USDT`}
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-muted">
              {mode === "EQUITY" ? "Capital a invertir" : `Margen Bybit (x${leverage})`}
            </div>
            <div
              className={`mt-0.5 text-sm font-bold ${
                calc.exceedsCapital ? "text-rose-400" : "text-emerald-400"
              }`}
            >
              ${calc.marginNeeded.toFixed(2)}
            </div>
          </div>
          <div className="flex items-center gap-1.5 font-sans text-[11px] text-body">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              {calc.exceedsCapital
                ? "El monto supera tu capital; reducí el % de riesgo o alejá el SL."
                : `Riesgo controlado (${riskPct}% de tu cuenta).`}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
