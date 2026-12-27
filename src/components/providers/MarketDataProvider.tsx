"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { buildBinanceTickerStreamUrl } from "@/lib/market/binance";
import { AssetQuote, CclQuote, MarketPricesResponse } from "@/lib/types";

export type WsStatus = "connecting" | "live" | "reconnecting" | "offline";
export type FlashDirection = "up" | "down";

interface MarketDataContextValue {
  assets: AssetQuote[];
  ccl: CclQuote | null;
  sources: MarketPricesResponse["sources"];
  wsStatus: WsStatus;
  loading: boolean;
  error: string | null;
  lastFetchedAt: string | null;
  flashMap: Record<string, { dir: FlashDirection; seq: number }>;
  refreshPrices: () => Promise<void>;
}

const MarketDataContext = createContext<MarketDataContextValue | null>(null);

interface BinanceStreamEnvelope {
  stream: string;
  data: {
    s: string; // symbol
    c: string; // last price
    P: string; // 24h price change percent
    h: string; // 24h high
    l: string; // 24h low
    q: string; // 24h quote volume
  };
}

export function MarketDataProvider({ children }: { children: React.ReactNode }) {
  const [assets, setAssets] = useState<AssetQuote[]>([]);
  const [ccl, setCcl] = useState<CclQuote | null>(null);
  const [sources, setSources] = useState<MarketPricesResponse["sources"]>({
    binance: "ok",
    yahoo: "ok",
    dolarapi: "ok",
  });
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [flashMap, setFlashMap] = useState<Record<string, { dir: FlashDirection; seq: number }>>(
    {},
  );

  const prevPricesRef = useRef<Record<string, number>>({});
  const seqRef = useRef(0);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch("/api/market/prices", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as MarketPricesResponse;

      setAssets((prev) => {
        // Keep freshest WS ticks for crypto if already loaded, and flash live 24/7 STOCK_FUTURES ticks!
        const prevBySymbol = new Map(prev.map((a) => [a.symbol, a]));
        const nextFlashes: Record<string, { dir: FlashDirection; seq: number }> = {};

        const merged = data.assets.map((incoming) => {
          const existing = prevBySymbol.get(incoming.symbol);
          const prevPx = prevPricesRef.current[incoming.symbol];
          if (
            incoming.market !== "CRYPTO" &&
            incoming.price !== null &&
            typeof prevPx === "number" &&
            prevPx !== incoming.price
          ) {
            seqRef.current += 1;
            nextFlashes[incoming.symbol] = {
              dir: incoming.price > prevPx ? "up" : "down",
              seq: seqRef.current,
            };
          }
          if (incoming.price !== null) {
            prevPricesRef.current[incoming.symbol] = incoming.price;
          }
          if (
            incoming.market === "CRYPTO" &&
            existing?.price !== null &&
            existing?.updatedAt &&
            incoming.updatedAt &&
            existing.updatedAt > incoming.updatedAt
          ) {
            return {
              ...incoming,
              price: existing.price,
              change24h: existing.change24h,
              high24h: existing.high24h,
              low24h: existing.low24h,
              volume24h: existing.volume24h,
              updatedAt: existing.updatedAt,
            };
          }
          return incoming;
        });

        if (Object.keys(nextFlashes).length > 0) {
          setFlashMap((prevFlashes) => ({ ...prevFlashes, ...nextFlashes }));
        }
        return merged;
      });

      setCcl(data.ccl);
      setSources(data.sources);
      setLastFetchedAt(data.fetchedAt);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando cotizaciones");
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch + live 10s poll for 24/7 Stock Perpetuals, USA stocks, CEDEARs, and CCL
  useEffect(() => {
    void fetchSnapshot();
    const timer = setInterval(() => {
      void fetchSnapshot();
    }, 10_000);
    return () => clearInterval(timer);
  }, [fetchSnapshot]);

  // Derive stable list of crypto symbols for Binance combined WebSocket
  const cryptoSymbolsKey = useMemo(() => {
    return assets
      .filter((a) => a.market === "CRYPTO")
      .map((a) => a.symbol)
      .sort()
      .join(",");
  }, [assets]);

  useEffect(() => {
    if (!cryptoSymbolsKey) {
      setWsStatus("offline");
      return;
    }

    const symbols = cryptoSymbolsKey.split(",");
    const streamUrl = buildBinanceTickerStreamUrl(symbols);
    if (!streamUrl) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      setWsStatus(attempt === 0 ? "connecting" : "reconnecting");

      try {
        ws = new WebSocket(streamUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setWsStatus("live");
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(event.data as string) as BinanceStreamEnvelope;
          const d = payload?.data;
          if (!d || !d.s) return;

          const sym = d.s.toUpperCase();
          const newPrice = Number(d.c);
          const change24h = Number(d.P);
          if (!Number.isFinite(newPrice)) return;

          const prevPrice = prevPricesRef.current[sym];
          if (typeof prevPrice === "number" && prevPrice !== newPrice) {
            const dir: FlashDirection = newPrice > prevPrice ? "up" : "down";
            seqRef.current += 1;
            const nextSeq = seqRef.current;
            setFlashMap((prev) => ({ ...prev, [sym]: { dir, seq: nextSeq } }));
          }
          prevPricesRef.current[sym] = newPrice;

          const nowIso = new Date().toISOString();
          setAssets((prev) =>
            prev.map((item) =>
              item.symbol === sym
                ? {
                    ...item,
                    price: newPrice,
                    change24h: Number.isFinite(change24h) ? change24h : item.change24h,
                    high24h: Number.isFinite(Number(d.h)) ? Number(d.h) : item.high24h,
                    low24h: Number.isFinite(Number(d.l)) ? Number(d.l) : item.low24h,
                    volume24h: Number.isFinite(Number(d.q)) ? Number(d.q) : item.volume24h,
                    updatedAt: nowIso,
                  }
                : item,
            ),
          );
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        ws?.close();
      };

      ws.onclose = () => {
        if (disposed) return;
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      attempt += 1;
      setWsStatus("reconnecting");
      const delay = Math.min(30_000, 1_500 * Math.pow(1.6, attempt));
      reconnectTimer = setTimeout(connect, delay);
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [cryptoSymbolsKey]);

  const value = useMemo<MarketDataContextValue>(
    () => ({
      assets,
      ccl,
      sources,
      wsStatus,
      loading,
      error,
      lastFetchedAt,
      flashMap,
      refreshPrices: fetchSnapshot,
    }),
    [assets, ccl, sources, wsStatus, loading, error, lastFetchedAt, flashMap, fetchSnapshot],
  );

  return <MarketDataContext.Provider value={value}>{children}</MarketDataContext.Provider>;
}

export function useMarketData() {
  const ctx = useContext(MarketDataContext);
  if (!ctx) {
    throw new Error("useMarketData debe usarse dentro de MarketDataProvider");
  }
  return ctx;
}
