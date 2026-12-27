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
import { useAppTheme } from "@/components/providers/ThemeProvider";
import { formatPrice } from "@/lib/format";
import { buildBinanceKlineStreamUrl } from "@/lib/market/binance";
import { TechnicalAnalysisResult } from "@/lib/quant";
import { Candle, MarketType, Timeframe } from "@/lib/types";

export interface ChartVisibility {
  ema200: boolean;
  wma200: boolean;
  levels: boolean;
  volumeProfile: boolean;
  smcZones: boolean;
  signalLevels: boolean;
  rsi14: boolean;
}

export interface ActiveSignalOverlay {
  id?: string;
  type: "COMPRA" | "VENTA" | "LONG" | "SHORT";
  status?: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  score: number;
}

export interface ChartSignalMarker {
  id: string;
  time: number; // Unix seconds
  type: "COMPRA" | "VENTA" | "LONG" | "SHORT";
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
  const { chartColors, isDark } = useAppTheme();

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
  const [smcBoxes, setSmcBoxes] = useState<
    Array<{
      top: number;
      height: number;
      kind: "FVG_BULL" | "FVG_BEAR" | "IFVG_BULL" | "IFVG_BEAR";
      label: string;
    }>
  >([]);

  useEffect(() => {
    setReadout(defaultReadout);
  }, [defaultReadout]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || candles.length === 0) return;

    const priceFormat = getPriceFormat(candles, currency);
    const totalHeight = visibility.rsi14 ? 510 : 400;

    const upColor = isDark ? "#10B981" : "#059669";
    const downColor = isDark ? "#F43F5E" : "#E11D48";
    const emaColor = isDark ? "#F59E0B" : "#D97706";
    const wmaColor = isDark ? "#A855F7" : "#7C3AED";
    const pocColor = isDark ? "rgba(251, 146, 60, 0.88)" : "rgba(217, 119, 6, 0.9)";

    const chart = createChart(container, {
      width: container.clientWidth,
      height: totalHeight,
      layout: {
        background: { type: ColorType.Solid, color: chartColors.bg },
        textColor: chartColors.text,
        fontFamily:
          '"Inter", "Segoe UI", ui-sans-serif, system-ui, sans-serif',
        fontSize: 11,
        panes: {
          separatorColor: chartColors.border,
          separatorHoverColor: emaColor,
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: chartColors.grid },
        horzLines: { color: chartColors.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: chartColors.crosshair,
          labelBackgroundColor: chartColors.crosshairLabelBg,
        },
        horzLine: {
          color: chartColors.crosshair,
          labelBackgroundColor: chartColors.crosshairLabelBg,
        },
      },
      rightPriceScale: {
        borderColor: chartColors.border,
        scaleMargins: { top: 0.1, bottom: 0.18 },
      },
      timeScale: {
        borderColor: chartColors.border,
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
        upColor,
        downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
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
            ? isDark
              ? "rgba(16, 185, 129, 0.2)"
              : "rgba(5, 150, 105, 0.22)"
            : isDark
              ? "rgba(244, 63, 94, 0.2)"
              : "rgba(225, 29, 72, 0.22)",
      })),
    );
    volumeSeriesRef.current = volumeSeries;

    // 3. EMA 200 (Clean line — exact value shown in header pill)
    const emaSeries = chart.addSeries(
      LineSeries,
      {
        color: emaColor,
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

    // 4. WMA 200 (Clean line — exact value shown in header pill)
    const wmaSeries = chart.addSeries(
      LineSeries,
      {
        color: wmaColor,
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

    // 5. Key Support & Resistance (Closest Support + Closest Resistance, subtle & clean)
    srPriceLinesRef.current = [];
    if (visibility.levels) {
      const closestSupport = analysis.latest.nearestSupport;
      const closestResistance = analysis.latest.nearestResistance;

      if (closestResistance) {
        srPriceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: closestResistance.price,
            color: isDark ? "rgba(244, 63, 94, 0.55)" : "rgba(225, 29, 72, 0.55)",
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
            color: isDark ? "rgba(16, 185, 129, 0.55)" : "rgba(5, 150, 105, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "Soporte",
          }),
        );
      }
    }

    // 5a. Volume Profile Key Lines: ONLY POC gets axis badge; VAH/VAL stay subtle
    if (visibility.volumeProfile && analysis.volumeProfile) {
      const vp = analysis.volumeProfile;
      srPriceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: vp.poc,
          color: pocColor,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: "POC",
        }),
        candleSeries.createPriceLine({
          price: vp.vah,
          color: chartColors.vaLine,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: "",
        }),
        candleSeries.createPriceLine({
          price: vp.val,
          color: chartColors.vaLine,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: "",
        }),
      );
    }

    // 5b. Active / Selected Signal Entry / TP / SL
    if (visibility.signalLevels && activeSignal) {
      srPriceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: activeSignal.entryPrice,
          color: chartColors.entryLine,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: "Entrada",
        }),
        candleSeries.createPriceLine({
          price: activeSignal.takeProfit,
          color: upColor,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "TP",
        }),
        candleSeries.createPriceLine({
          price: activeSignal.stopLoss,
          color: downColor,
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
        const isShort = m.type === "SHORT" || m.type === "VENTA";
        const suffix =
          m.status === "WON" ? " ✓" : m.status === "LOST" ? " ✗" : "";
        builtMarkers.push({
          time: snapped as UTCTimestamp,
          position: isShort ? "aboveBar" : "belowBar",
          color: isShort ? downColor : upColor,
          shape: isShort ? "arrowDown" : "arrowUp",
          text: `${m.type}${suffix}`,
        });
      }

      builtMarkers.sort((a, b) => Number(a.time) - Number(b.time));
      if (builtMarkers.length > 0) {
        createSeriesMarkers(candleSeries, builtMarkers);
      }
    }

    // 6. RSI (14) Synchronized Sub-Pane
    if (visibility.rsi14) {
      const rsiSeries = chart.addSeries(
        LineSeries,
        {
          color: emaColor,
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
        color: isDark ? "rgba(244, 63, 94, 0.5)" : "rgba(225, 29, 72, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "70",
      });
      rsiSeries.createPriceLine({
        price: 50,
        color: isDark ? "rgba(148, 163, 184, 0.25)" : "rgba(100, 116, 139, 0.25)",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: "",
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: isDark ? "rgba(16, 185, 129, 0.5)" : "rgba(5, 150, 105, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "30",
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

    // Default visible range: clean last ~125 candles
    const totalBars = candles.length;
    if (totalBars > 125) {
      chart.timeScale().setVisibleLogicalRange({
        from: totalBars - 125,
        to: totalBars + 8,
      });
    } else {
      chart.timeScale().fitContent();
    }

    // Crosshair sync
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

    // Left-aligned translucent Volume Profile histogram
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

    const syncSmcZones = () => {
      if (!visibility.smcZones || !analysis.smc) {
        setSmcBoxes([]);
        return;
      }
      const zones: Array<{
        top: number;
        height: number;
        kind: "FVG_BULL" | "FVG_BEAR" | "IFVG_BULL" | "IFVG_BEAR";
        label: string;
      }> = [];

      const pushZone = (
        low: number,
        high: number,
        kind: "FVG_BULL" | "FVG_BEAR" | "IFVG_BULL" | "IFVG_BEAR",
        label: string,
      ) => {
        const yTop = candleSeries.priceToCoordinate(high);
        const yBot = candleSeries.priceToCoordinate(low);
        if (yTop === null || yBot === null) return;
        const top = Math.min(yTop, yBot);
        const h = Math.max(6, Math.abs(yBot - yTop));
        if (top + h < 6 || top > mainPaneMaxHeight) return;
        zones.push({ top, height: h, kind, label });
      };

      for (const f of analysis.smc.activeBullishFvgs.slice(-2)) {
        pushZone(f.low, f.high, "FVG_BULL", "FVG Alcista");
      }
      for (const f of analysis.smc.activeBearishFvgs.slice(-2)) {
        pushZone(f.low, f.high, "FVG_BEAR", "FVG Bajista");
      }
      for (const f of analysis.smc.activeBullishIfvgs.slice(-1)) {
        pushZone(f.low, f.high, "IFVG_BULL", "IFVG Alcista");
      }
      for (const f of analysis.smc.activeBearishIfvgs.slice(-1)) {
        pushZone(f.low, f.high, "IFVG_BEAR", "IFVG Bajista");
      }
      setSmcBoxes(zones);
    };

    const syncOverlays = () => {
      syncVpOverlay();
      syncSmcZones();
    };

    const rafId = requestAnimationFrame(syncOverlays);
    chart.timeScale().subscribeVisibleLogicalRangeChange(syncOverlays);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          chart.applyOptions({ width: w });
          syncOverlays();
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
    visibility.smcZones,
    visibility.signalLevels,
    visibility.rsi14,
    activeSignal,
    signalMarkers,
    candleMap,
    emaMap,
    wmaMap,
    rsiMap,
    defaultReadout,
    chartColors,
    isDark,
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
    <div
      className="overflow-hidden rounded-xl border transition-colors"
      style={{
        backgroundColor: chartColors.bg,
        borderColor: "var(--border-main)",
      }}
    >
      {/* Clean Dedicated Legend Bar ABOVE the canvas */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-xs"
        style={{
          backgroundColor: "var(--bg-subtle)",
          borderColor: "var(--border-main)",
        }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
          <span className="font-sans text-xs font-bold" style={{ color: "var(--text-main)" }}>
            OHLC ({timeframe})
          </span>
          <span style={{ color: "var(--text-muted)" }}>
            Ap{" "}
            <span style={{ color: isUpCandle ? "var(--bull-text)" : "var(--bear-text)" }}>
              {formatPrice(readout.open, currency)}
            </span>
          </span>
          <span style={{ color: "var(--text-muted)" }}>
            Máx{" "}
            <span style={{ color: isUpCandle ? "var(--bull-text)" : "var(--bear-text)" }}>
              {formatPrice(readout.high, currency)}
            </span>
          </span>
          <span style={{ color: "var(--text-muted)" }}>
            Mín{" "}
            <span style={{ color: isUpCandle ? "var(--bull-text)" : "var(--bear-text)" }}>
              {formatPrice(readout.low, currency)}
            </span>
          </span>
          <span style={{ color: "var(--text-muted)" }}>
            Cierre{" "}
            <span className="font-semibold" style={{ color: isUpCandle ? "var(--bull-text)" : "var(--bear-text)" }}>
              {formatPrice(readout.close, currency)}
            </span>
          </span>
        </div>

        {/* Indicator Value Pills */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
          {visibility.ema200 && readout.ema200 !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 px-2 py-0.5 font-semibold text-amber-400">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              EMA 200: {formatPrice(readout.ema200, currency)}
            </span>
          )}
          {visibility.wma200 && readout.wma200 !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/12 px-2 py-0.5 font-semibold text-purple-400">
              <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
              WMA 200: {formatPrice(readout.wma200, currency)}
            </span>
          )}
          {visibility.volumeProfile && analysis.volumeProfile && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/12 px-2 py-0.5 font-semibold text-orange-400">
              <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
              POC: {formatPrice(analysis.volumeProfile.poc, currency)}
            </span>
          )}
          {visibility.rsi14 && readout.rsi14 !== null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/12 px-2 py-0.5 font-semibold text-teal-400">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
              RSI: {readout.rsi14.toFixed(1)}
            </span>
          )}
        </div>
      </div>

      {/* Chart Canvas + Left-Aligned Volume Profile + SMC FVG/IFVG Zones */}
      <div className="relative w-full">
        {visibility.smcZones && smcBoxes.length > 0 && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-[4] overflow-hidden pr-[72px]"
            style={{ height: "372px" }}
          >
            {smcBoxes.map((box, idx) => {
              const isBull = box.kind === "FVG_BULL" || box.kind === "IFVG_BULL";
              const isIfvg = box.kind === "IFVG_BULL" || box.kind === "IFVG_BEAR";
              return (
                <div
                  key={idx}
                  className="absolute left-[112px] right-[74px] flex items-center justify-end pr-2"
                  style={{
                    top: `${box.top}px`,
                    height: `${box.height}px`,
                    backgroundColor: isIfvg
                      ? "rgba(245, 158, 11, 0.13)"
                      : isBull
                        ? "rgba(16, 185, 129, 0.11)"
                        : "rgba(244, 63, 94, 0.11)",
                    borderTop: `1px dashed ${
                      isIfvg ? "rgba(245, 158, 11, 0.45)" : isBull ? "rgba(16, 185, 129, 0.4)" : "rgba(244, 63, 94, 0.4)"
                    }`,
                    borderBottom: `1px dashed ${
                      isIfvg ? "rgba(245, 158, 11, 0.45)" : isBull ? "rgba(16, 185, 129, 0.4)" : "rgba(244, 63, 94, 0.4)"
                    }`,
                  }}
                >
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold"
                    style={{
                      color: isIfvg ? "#F59E0B" : isBull ? "#10B981" : "#F43F5E",
                    }}
                  >
                    {box.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {visibility.volumeProfile && vpBars.length > 0 && (
          <div
            className="pointer-events-none absolute left-0 top-0 z-[5] w-[104px] overflow-hidden"
            style={{ height: visibility.rsi14 ? "372px" : "372px" }}
          >
            {vpBars.map((bar, idx) => (
              <div
                key={idx}
                className="absolute left-0 flex overflow-hidden rounded-r-[3px]"
                style={{
                  top: `${bar.top}px`,
                  height: `${bar.height}px`,
                  width: `${Math.max(4, bar.widthPct)}%`,
                  opacity: isDark
                    ? bar.isPoc
                      ? 0.62
                      : bar.inValueArea
                        ? 0.34
                        : 0.14
                    : bar.isPoc
                      ? 0.52
                      : bar.inValueArea
                        ? 0.28
                        : 0.12,
                }}
              >
                <div
                  style={{
                    width: `${bar.buyPct}%`,
                    backgroundColor: bar.isPoc ? "#EA580C" : "#059669",
                  }}
                />
                <div
                  style={{
                    width: `${100 - bar.buyPct}%`,
                    backgroundColor: bar.isPoc ? "#D97706" : "#E11D48",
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
