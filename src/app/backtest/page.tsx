import React, { Suspense } from "react";
import { BacktestClient } from "@/components/backtest/BacktestClient";

export const dynamic = "force-dynamic";

export default function BacktestPage() {
  return (
    <Suspense
      fallback={
        <div className="surface-card rounded-2xl p-10 text-center text-xs text-muted">
          Cargando simulador de backtesting...
        </div>
      }
    >
      <BacktestClient />
    </Suspense>
  );
}
