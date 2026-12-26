import React, { Suspense } from "react";
import { MarketsTerminal } from "@/components/chart/MarketsTerminal";

export default function MarketsPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-zinc-800 bg-[#141418] p-10 text-center font-mono text-xs text-zinc-400">
          Inicializando terminal de gráficos...
        </div>
      }
    >
      <MarketsTerminal />
    </Suspense>
  );
}
