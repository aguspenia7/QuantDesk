import type { Metadata } from "next";
import { TerminalShell } from "@/components/layout/TerminalShell";
import { MarketDataProvider } from "@/components/providers/MarketDataProvider";
import { NotificationProvider } from "@/components/providers/NotificationProvider";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuantDesk | Análisis Cuantitativo & Mercados en Vivo",
  description:
    "Plataforma minimalista full-stack para monitoreo en tiempo real de Crypto, Acciones USA y CEDEARs con indicadores técnicos, Volume Profile, ballenas y ejecución en Bybit.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" data-theme="twilight" suppressHydrationWarning>
      <body className="min-h-screen antialiased selection:bg-amber-500/20">
        <ThemeProvider>
          <MarketDataProvider>
            <NotificationProvider>
              <TerminalShell>{children}</TerminalShell>
            </NotificationProvider>
          </MarketDataProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
