import type { Metadata } from "next";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MarketDataProvider } from "@/components/providers/MarketDataProvider";
import { NotificationProvider } from "@/components/providers/NotificationProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "QUANT TERMINAL | Monitoreo en Vivo & Señales Cuantitativas",
  description:
    "Terminal financiera profesional para monitoreo en tiempo real de Crypto, Acciones USA y CEDEARs con análisis técnico automatizado.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark">
      <body className="min-h-screen bg-[#09090B] text-zinc-100 antialiased selection:bg-amber-400/25 selection:text-amber-100">
        <MarketDataProvider>
          <NotificationProvider>
            <TerminalShell>{children}</TerminalShell>
          </NotificationProvider>
        </MarketDataProvider>
      </body>
    </html>
  );
}
