"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineSeries,
  LineStyle,
  SeriesMarker,
  UTCTimestamp,
} from "lightweight-charts";
import { formatPrice } from "@/lib/format";
import { buildBinanceKlineStreamUrl } from "@/lib/market/binance";
import { TechnicalAnalysisResult } from "@/lib/quant";
import { Candle, MarketType, Timeframe } from "@/lib/types";

export interface ChartVisibility {
  ema200: boolean;
  wma200: boolean;
  levels: boolean;
  volumeProfile: boolean;
  signalLevels: boolean;
  rsi14: boolean;
}

export interface ActiveSignalOverlay {
  id?: string;
  type: "COMPRA" | "LONG" | "SHORT";
  status?: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  score: number;
}

export interface ChartSignalMarker {
  id: string;
  time: number; // Unix seconds
  type: "COMPRA" | "LONG" | "SHORT";
  status: string;
  score: number;
}

interface TradingTerminalChartProps {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  currency: "USDT" | "USD" | "ARS";
  candles: Candle[];
  analysis: TechnicalAnalysisResult;
  visibility: ChartVisibility;
  activeSignal?: ActiveSignalOverlay | null;
  signalMarkers?: ChartSignalMarker[];
}

interface CrosshairReadout {
  time: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  ema200: number | null;
  wma200: number | null;
  rsi14: number | null;
}

function getPriceFormat(candles: Candle[], currency: "USDT" | "USD" | "ARS") {
  const sample = candles.length > 0 ? candles[candles.length - 1].close : 100;
  if (currency === "ARS") {
    return { type: "price" as const, precision: 2, minMove: 0.01 };
  }
  if (sample < 1) {
    return { type: "price" as const, precision: 4, minMove: 0.0001 };
  }
  if (sample < 10) {
    return { type: "price" as const, precision: 3, minMove: 0.001 };
  }
  return { type: "price" as const, precision: 2, minMove: 0.01 };
}

export function TradingTerminalChart({
  symbol,
  market,
  timeframe,
  currency,
  candles,
  analysis,
  visibility,
  activeSignal,
  signalMarkers = [],
}: TradingTerminalChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const wmaSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const srPriceLinesRef = useRef<IPriceLine[]>([]);

  const emaMap = useMemo(
    () => new Map(analysis.ema200.map((p) => [p.time, p.value])),
    [analysis.ema200],
  );
  const wmaMap = useMemo(
    () => new Map(analysis.wma200.map((p) => [p.time, p.value])),
    [analysis.wma200],
  );
  const rsiMap = useMemo(
    () => new Map(analysis.rsi14.map((p) => [p.time, p.value])),
    [analysis.rsi14],
  );
  const candleMap = useMemo(
    () => new Map(candles.map((c) => [c.time, c])),
    [candles],
  );

  const defaultReadout = useMemo<CrosshairReadout>(() => {
    const last = candles[candles.length - 1];
    return {
      time: last?.time ?? null,
      open: last?.open ?? null,
      high: last?.high ?? null,
      low: last?.low ?? null,
      close: last?.close ?? null,
      ema200: analysis.latest.ema200,
      wma200: analysis.latest.wma200,
      rsi14: analysis.latest.rsi14,
    };
  }, [candles, analysis.latest]);

  const [readout, setReadout] = useState<CrosshairReadout>(defaultReadout);
  const [vpBars, setVpBars] = useState<
    Array<{
      top: number;
      height: number;
      widthPct: number;
      buyPct: number;
      isPoc: boolean;
      inValueArea: boolean;
    }>
  >([]);

  useEffect(() => {
    setReadout(defaultReadout);
  }, [defaultReadout]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || candles.length === 0) return;

    const priceFormat = getPriceFormat(candles, currency);
    const totalHeight = visibility.rsi14 ? 540 : 420;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: totalHeight,
      layout: {
        background: { type: ColorType.Solid, color: "#0D0D10" },
        textColor: "#A1A1AA",
        fontFamily:
          '"Inter", "Segoe UI", ui-sans-serif, system-ui, sans-serif',
        fontSize: 11,
        panes: {
          separatorColor: "rgba(255, 255, 255, 0.08)",
          separatorHoverColor: "#F59E0B",
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.04)" },
        horzLines: { color: "rgba(255, 255, 255, 0.04)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "rgba(245, 158, 11, 0.45)",
          labelBackgroundColor: "#27272A",
        },
        horzLine: {
          color: "rgba(245, 158, 11, 0.45)",
          labelBackgroundColor: "#27272A",
        },
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        scaleMargins: { top: 0.1, bottom: 0.18 },
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        timeVisible: timeframe !== "1d",
        secondsVisible: false,
        rightOffset: 10,
      },
    });

    chartRef.current = chart;

    // 1. Candlestick Series (Pane 0)
    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: "#10B981",
        downColor: "#F43F5E",
        borderUpColor: "#10B981",
        borderDownColor: "#F43F5E",
        wickUpColor: "#10B981",
        wickDownColor: "#F43F5E",
        priceFormat,
      },
      0,
    );
    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );
    candleSeriesRef.current = candleSeries;

    // 2. Subtle Volume Histogram (Pane 0 bottom)
    const volumeSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        priceScaleId: "volume",
        lastValueVisible: false,
        priceLineVisible: false,
      },
      0,
    );
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.85, bottom: 0 },
    });
    volumeSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color:
          c.close >= c.open
            ? "rgba(16, 185, 129, 0.18)"
            : "rgba(244, 63, 94, 0.18)",
      })),
    );
    volumeSeriesRef.current = volumeSeries;

    // 3. EMA 200 (Clean line — no right-axis clutter; exact price shown in header pills)
    const emaSeries = chart.addSeries(
      LineSeries,
      {
        color: "#F59E0B",
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        visible: visibility.ema200,
        priceFormat,
      },
      0,
    );
    emaSeries.setData(
      analysis.ema200.map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.value,
      })),
    );
    emaSeriesRef.current = emaSeries;

    // 4. WMA 200 (Clean line — no right-axis clutter; exact price shown in header pills)
    const wmaSeries = chart.addSeries(
      LineSeries,
      {
        color: "#A855F7",
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: false,
        visible: visibility.wma200,
        priceFormat,
      },
      0,
    );
    wmaSeries.setData(
      analysis.wma200.map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.value,
      })),
    );
    wmaSeriesRef.current = wmaSeries;

    // 5. Key Support & Resistance (ONLY closest Support + closest Resistance, subtle & non-overlapping)
    srPriceLinesRef.current = [];
    if (visibility.levels) {
      const closestSupport = analysis.latest.nearestSupport;
      const closestResistance = analysis.latest.nearestResistance;

      if (closestResistance) {
        srPriceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: closestResistance.price,
            color: "rgba(244, 63, 94, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "Resistencia",
          }),
        );
      }
      if (closestSupport) {
        srPriceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: closestSupport.price,
            color: "rgba(16, 185, 129, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "Soporte",
          }),
        );
      }
    }

    // 5a. Volume Profile Key Lines: ONLY POC gets a clean axis badge; VAH/VAL are subtle range lines
    if (visibility.volumeProfile && analysis.volumeProfile) {
      const vp = analysis.volumeProfile;
      srPriceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: vp.poc,
          color: "rgba(251, 146, 60, 0.85)",
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: "POC",
        }),
        candleSeries.createPriceLine({
          price: vp.vah,
          color: "rgba(212, 212, 216, 0.32)",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: "",
        }),
        candleSeries.createPriceLine({
          price: vp.val,
          color: "rgba(212, 212, 216, 0.32)",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: "",
        }),
      );
    }

    // 5b. Active / Selected Signal Entry / TP / SL (Clean & unmistakable on the right axis)
    if (visibility.signalLevels && activeSignal) {
      srPriceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: activeSignal.entryPrice,
          color: "#F4F4F5",
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: "Entrada",
        }),
        candleSeries.createPriceLine({
          price: activeSignal.takeProfit,
          color: "#10B981",
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "TP",
        }),
        candleSeries.createPriceLine({
          price: activeSignal.stopLoss,
          color: "#F43F5E",
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "SL",
        }),
      );
    }

    // 5c. Signal Arrow Markers on trigger candles
    if (visibility.signalLevels && signalMarkers.length > 0 && candles.length > 0) {
      const firstCandleTime = candles[0].time;
      const lastCandleTime = candles[candles.length - 1].time;

      const findNearestBarTime = (targetSec: number): number | null => {
        if (targetSec < firstCandleTime || targetSec > lastCandleTime + 86400) return null;
        let bestTime = candles[0].time;
        let bestDiff = Math.abs(candles[0].time - targetSec);
        for (let i = 1; i < candles.length; i++) {
          const diff = Math.abs(candles[i].time - targetSec);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestTime = candles[i].time;
          }
        }
        return bestTime;
      };

      const builtMarkers: SeriesMarker<UTCTimestamp>[] = [];
      for (const m of signalMarkers) {
        const snapped = findNearestBarTime(m.time);
        if (snapped === null) continue;
        const isShort = m.type === "SHORT";
        const suffix =
          m.status === "WON" ? " ✓" : m.status === "LOST" ? " ✗" : "";
        builtMarkers.push({
          time: snapped as UTCTimestamp,
          position: isShort ? "aboveBar" : "belowBar",
          color: isShort ? "#F43F5E" : "#10B981",
          shape: isShort ? "arrowDown" : "arrowUp",
          text: `${m.type}${suffix}`,
        });
      }

      builtMarkers.sort((a, b) => Number(a.time) - Number(b.time));
      if (builtMarkers.length > 0) {
        createSeriesMarkers(candleSeries, builtMarkers);
      }
    }

    // 6. RSI (14) Synchronized Sub-Pane (Pane 1 — clean without redundant axis labels)
    if (visibility.rsi14) {
      const rsiSeries = chart.addSeries(
        LineSeries,
        {
          color: "#F59E0B",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          title: "",
          priceFormat: { type: "price", precision: 1, minMove: 0.1 },
          autoscaleInfoProvider: () => ({
            priceRange: { minValue: 18, maxValue: 82 },
          }),
        },
        1,
      );
      rsiSeries.setData(
        analysis.rsi14.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        })),
      );
      rsiSeries.createPriceLine({
        price: 70,
        color: "rgba(244, 63, 94, 0.55)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "Sobrecompra 70",
      });
      rsiSeries.createPriceLine({
        price: 50,
        color: "rgba(148, 163, 184, 0.25)",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: "",
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: "rgba(16, 185, 129, 0.55)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "Sobreventa 30",
      });
      rsiSeriesRef.current = rsiSeries;

      const panes = chart.panes();
      if (panes.length >= 2) {
        panes[0].setStretchFactor(0.76);
        panes[1].setStretchFactor(0.24);
      }
    } else {
      rsiSeriesRef.current = null;
    }

    // Default visible range: clean last ~130 candles
    const totalBars = candles.length;
    if (totalBars > 130) {
      chart.timeScale().setVisibleLogicalRange({
        from: totalBars - 130,
        to: totalBars + 8,
      });
    } else {
      chart.timeScale().fitContent();
    }

    // Crosshair sync with top bar
    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== "number") {
        setReadout(defaultReadout);
        return;
      }
      const t = param.time;
      const c = candleMap.get(t);
      if (!c) {
        setReadout(defaultReadout);
        return;
      }
      setReadout({
        time: t,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        ema200: emaMap.get(t) ?? null,
        wma200: wmaMap.get(t) ?? null,
        rsi14: rsiMap.get(t) ?? null,
      });
    });

    // Translucent Volume Profile histogram anchored on LEFT edge (zero clash with right price axis!)
    const mainPaneMaxHeight = visibility.rsi14 ? Math.round(totalHeight * 0.74) : totalHeight - 28;
    const syncVpOverlay = () => {
      if (!visibility.volumeProfile || !analysis.volumeProfile) {
        setVpBars([]);
        return;
      }
      const computed: Array<{
        top: number;
        height: number;
        widthPct: number;
        buyPct: number;
        isPoc: boolean;
        inValueArea: boolean;
      }> = [];

      for (const bin of analysis.volumeProfile.bins) {
        const yTop = candleSeries.priceToCoordinate(bin.priceHigh);
        const yBot = candleSeries.priceToCoordinate(bin.priceLow);
        if (yTop === null || yBot === null) continue;
        const top = Math.min(yTop, yBot);
        const rawH = Math.max(2, Math.abs(yBot - yTop) - 1);
        if (top + rawH < 8 || top > mainPaneMaxHeight) continue;
        const buyPct =
          bin.totalVolume > 0 ? (bin.buyVolume / bin.totalVolume) * 100 : 50;
        computed.push({
          top,
          height: rawH,
          widthPct: bin.volumePercent,
          buyPct,
          isPoc: bin.isPoc,
          inValueArea: bin.inValueArea,
        });
      }
      setVpBars(computed);
    };

    const rafId = requestAnimationFrame(syncVpOverlay);
    chart.timeScale().subscribeVisibleLogicalRangeChange(syncVpOverlay);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          chart.applyOptions({ width: w });
          syncVpOverlay();
        }
      }
    });
    observer.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      srPriceLinesRef.current = [];
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      emaSeriesRef.current = null;
      wmaSeriesRef.current = null;
      rsiSeriesRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
  }, [
    candles,
    analysis,
    currency,
    timeframe,
    visibility.ema200,
    visibility.wma200,
    visibility.levels,
    visibility.volumeProfile,
    visibility.signalLevels,
    visibility.rsi14,
    activeSignal,
    signalMarkers,
    candleMap,
    emaMap,
    wmaMap,
    rsiMap,
    defaultReadout,
  ]);

  // Live Binance Kline WebSocket updates for Crypto charts
  useEffect(() => {
    if (market !== "CRYPTO" || candles.length === 0) return;

    const url = buildBinanceKlineStreamUrl(symbol, timeframe);
    let ws: WebSocket | null = null;
    let disposed = false;

    try {
      ws = new WebSocket(url);
      ws.onmessage = (event) => {
        if (disposed || !candleSeriesRef.current) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            k?: { t: number; o: string; h: string; l: string; c: string; v: string };
          };
          const k = msg?.k;
          if (!k) return;

          const time = Math.floor(k.t / 1000) as UTCTimestamp;
          const open = Number(k.o);
          const high = Number(k.h);
          const low = Number(k.l);
          const close = Number(k.c);
          const volume = Number(k.v);

          if (
            !Number.isFinite(open) ||
            !Number.isFinite(high) ||
            !Number.isFinite(low) ||
            !Number.isFinite(close)
          ) {
            return;
          }

          candleSeriesRef.current.update({ time, open, high, low, close });
          volumeSeriesRef.current?.update({
            time,
            value: Number.isFinite(volume) ? volume : 0,
            color:
              close >= open
                ? "rgba(16, 185, 129, 0.22)"
                : "rgba(244, 63, 94, 0.22)",
          });
        } catch {
          // Ignore malformed frame
        }
      };
    } catch {
      // Non-fatal
    }

    return () => {
      disposed = true;
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [market, symbol, timeframe, candles.length]);

  const isUpCandle = (readout.close ?? 0) >= (readout.open ?? 0);

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800/80 bg-[#0D0D10]">
      {/* Clean Dedicated Legend Bar ABOVE the canvas (never overlaps candles!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
          <span className="font-sans text-xs font-bold text-zinc-200">
            Vela ({timeframe})
          </span>
          <span className="text-zinc-400">
            Ap{" "}
            <span className={isUpCandle ? "text-emerald-400" : "text-rose-400"}>
              {formatPrice(readout.open, currency)}
            </span>
          </span>
          <span className="text-zinc-400">
            Máx{" "}
            <span className={isUpCandle ? "text-emerald-400" : "text-rose-400"}>
              {formatPrice(readout.high, currency)}
            </span>
          </span>
          <span className="text-zinc-400">
            Mín{" "}
            <span className={isUpCandle ? "text-emerald-400" : "text-rose-400"}>
              {formatPrice(readout.low, currency)}
            </span>
          </span>
          <span className="text-zinc-400">
            Cierre{" "}
            <span className={isUpCandle ? "text-emerald-400" : "text-rose-400"}>
              {formatPrice(readout.close, currency)}
            </span>
          </span>
        </div>

        {/* Indicator Value Pills */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          {visibility.ema200 && readout.ema200 !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2 py-0.5 text-amber-300 ring-1 ring-amber-500/20">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              EMA 200: {formatPrice(readout.ema200, currency)}
            </span>
          )}
          {visibility.wma200 && readout.wma200 !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/10 px-2 py-0.5 text-purple-300 ring-1 ring-purple-500/20">
              <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
              WMA 200: {formatPrice(readout.wma200, currency)}
            </span>
          )}
          {visibility.volumeProfile && analysis.volumeProfile && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-2 py-0.5 text-orange-300 ring-1 ring-orange-500/20">
              <span className="h-1.5 w-1.5 rounded-full bg-orange-400" />
              POC: {formatPrice(analysis.volumeProfile.poc, currency)}
            </span>
          )}
          {visibility.rsi14 && readout.rsi14 !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2 py-0.5 text-amber-300 ring-1 ring-amber-500/20">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              RSI: {readout.rsi14.toFixed(1)}
            </span>
          )}
        </div>
      </div>

      {/* Chart Canvas + Left-Aligned Volume Profile Histogram */}
      <div className="relative w-full">
        {visibility.volumeProfile && vpBars.length > 0 && (
          <div
            className="pointer-events-none absolute left-0 top-0 z-[5] w-[110px] overflow-hidden"
            style={{ height: visibility.rsi14 ? "396px" : "392px" }}
          >
            {vpBars.map((bar, idx) => (
              <div
                key={idx}
                className="absolute left-0 flex overflow-hidden rounded-r-[3px]"
                style={{
                  top: `${bar.top}px`,
                  height: `${bar.height}px`,
                  width: `${Math.max(4, bar.widthPct)}%`,
                  opacity: bar.isPoc ? 0.65 : bar.inValueArea ? 0.36 : 0.16,
                }}
              >
                <div
                  style={{
                    width: `${bar.buyPct}%`,
                    backgroundColor: bar.isPoc ? "#FB923C" : "#10B981",
                  }}
                />
                <div
                  style={{
                    width: `${100 - bar.buyPct}%`,
                    backgroundColor: bar.isPoc ? "#F59E0B" : "#F43F5E",
                  }}
                />
              </div>
            ))}
          </div>
        )}

        <div ref={containerRef} className="w-full" />
      </div>
    </div>
  );
}
