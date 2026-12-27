import { Suspense } from "react";
import { PortfolioSimClient } from "@/components/portfolio/PortfolioSimClient";

export const dynamic = "force-dynamic";

export default function PortfolioPage() {
  return (
    <Suspense
      fallback={
        <div className="surface-card rounded-2xl p-8 text-center text-xs text-muted">
          Cargando Cartera Simulada...
        </div>
      }
    >
      <PortfolioSimClient />
    </Suspense>
  );
}
