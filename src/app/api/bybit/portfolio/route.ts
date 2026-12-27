import { NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import {
  BybitClosedPnlInfo,
  BybitPositionInfo,
  getBybitClosedPnl,
  getBybitOpenPositions,
  getBybitWalletBalance,
} from "@/lib/bybit/client";

export const dynamic = "force-dynamic";

async function fetchPublicPrices(symbols: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const unique = Array.from(new Set(symbols.map((s) => s.toUpperCase())));
  await Promise.allSettled(
    unique.map(async (sym) => {
      try {
        const res = await fetch(
          `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(sym)}`,
          { cache: "no-store", signal: AbortSignal.timeout(5_000) },
        );
        if (!res.ok) return;
        const json = (await res.json()) as { price?: string };
        const px = Number(json.price);
        if (Number.isFinite(px) && px > 0) map.set(sym, px);
      } catch {
        // Ignore single ticker miss
      }
    }),
  );
  return map;
}

export async function GET() {
  await ensureSqliteWal();
  const demoMode = isDemoMode();

  // Fetch local followed orders (alerts the user chose to follow)
  const orders = await prisma.bybitOrder.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  // Enrich with original signal metadata (timeframe, score, type) where linked
  const signalIds = orders
    .map((o) => o.signalId)
    .filter((id): id is string => Boolean(id));

  const linkedSignals =
    signalIds.length > 0
      ? await prisma.signal.findMany({
          where: { id: { in: signalIds } },
          select: {
            id: true,
            timeframe: true,
            type: true,
            score: true,
            entryPrice: true,
            createdAt: true,
          },
        })
      : [];
  const signalById = new Map(linkedSignals.map((s) => [s.id, s]));

  // =========================================================
  // PUBLIC DEMO MODE: Simulated wallet + live PnL strictly from user's follow entryPrice
  // =========================================================
  if (demoMode) {
    const simOpenOrders = orders.filter((o) => o.status === "SIMULATED");
    const livePrices = await fetchPublicPrices(simOpenOrders.map((o) => o.symbol));

    const demoPositions = simOpenOrders.map((o) => {
      const mark = livePrices.get(o.symbol) ?? o.entryPrice;
      const qty = Number(o.qty) || 0;
      const isShort = o.side === "Sell";
      const pnlUsd = isShort ? (o.entryPrice - mark) * qty : (mark - o.entryPrice) * qty;
      const roiPct = o.marginUsd > 0 ? (pnlUsd / o.marginUsd) * 100 : 0;
      const sig = o.signalId ? signalById.get(o.signalId) : null;

      return {
        key: o.id,
        orderId: o.id,
        symbol: o.symbol,
        side: o.side as "Buy" | "Sell",
        direction: isShort ? "SHORT" : "LONG",
        size: qty,
        qtyStr: o.qty,
        entryPrice: o.entryPrice,
        markPrice: mark,
        positionValue: Number((qty * mark).toFixed(2)),
        marginUsd: o.marginUsd,
        leverage: o.leverage,
        unrealisedPnl: Number(pnlUsd.toFixed(4)),
        roiPercent: Number(roiPct.toFixed(2)),
        takeProfit: o.takeProfit,
        stopLoss: o.stopLoss,
        liqPrice: null as number | null,
        openedAt: o.createdAt.toISOString(),
        followedSignal: sig
          ? {
              id: sig.id,
              timeframe: sig.timeframe,
              type: sig.type,
              score: sig.score,
              signalEntryPrice: sig.entryPrice,
            }
          : null,
      };
    });

    const marginInUse = demoPositions.reduce((acc, p) => acc + p.marginUsd, 0);
    const totalUnrealisedPnl = demoPositions.reduce((acc, p) => acc + p.unrealisedPnl, 0);
    const demoBaseBalance = 25; // Clean $25 USDT simulated demo account
    const availableBalance = Math.max(0, demoBaseBalance - marginInUse);
    const totalEquity = demoBaseBalance + totalUnrealisedPnl;

    return NextResponse.json(
      {
        connected: true,
        demoMode: true,
        testnet: true,
        account: {
          accountType: "DEMO SIMULADO",
          totalEquity: Number(totalEquity.toFixed(2)),
          walletBalance: demoBaseBalance,
          availableBalance: Number(availableBalance.toFixed(2)),
          marginInUse: Number(marginInUse.toFixed(2)),
          unrealizedPnl: Number(totalUnrealisedPnl.toFixed(4)),
          unrealizedRoiPercent:
            marginInUse > 0 ? Number(((totalUnrealisedPnl / marginInUse) * 100).toFixed(2)) : 0,
        },
        positions: demoPositions,
        followedOrders: orders.map((o) => {
          const pos = demoPositions.find((p) => p.orderId === o.id);
          const sig = o.signalId ? signalById.get(o.signalId) : null;
          return {
            id: o.id,
            symbol: o.symbol,
            side: o.side,
            direction: o.side === "Sell" ? "SHORT" : "LONG",
            marginUsd: o.marginUsd,
            leverage: o.leverage,
            notionalUsd: o.notionalUsd,
            qty: o.qty,
            entryPrice: o.entryPrice,
            livePrice: pos?.markPrice ?? null,
            takeProfit: o.takeProfit,
            stopLoss: o.stopLoss,
            status: o.status === "SIMULATED" ? "OPEN" : o.status,
            pnlUsd: pos ? pos.unrealisedPnl : null,
            roiPercent: pos ? pos.roiPercent : null,
            createdAt: o.createdAt.toISOString(),
            signal: sig
              ? { timeframe: sig.timeframe, type: sig.type, score: sig.score }
              : null,
          };
        }),
        closedPnl: [] as BybitClosedPnlInfo[],
        syncedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // =========================================================
  // LIVE BYBIT ACCOUNT MODE (Mainnet or Testnet)
  // =========================================================
  const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });
  if (!cfg?.bybitEnabled || !cfg.bybitApiKey || !cfg.bybitApiSecret) {
    return NextResponse.json(
      {
        connected: false,
        demoMode: false,
        testnet: cfg?.bybitTestnet ?? false,
        error: "Conectá tu API Key y Secret de Bybit en Ajustes para ver tu saldo y operaciones en vivo.",
        account: null,
        positions: [],
        followedOrders: orders.map((o) => {
          const sig = o.signalId ? signalById.get(o.signalId) : null;
          return {
            id: o.id,
            symbol: o.symbol,
            side: o.side,
            direction: o.side === "Sell" ? "SHORT" : "LONG",
            marginUsd: o.marginUsd,
            leverage: o.leverage,
            notionalUsd: o.notionalUsd,
            qty: o.qty,
            entryPrice: o.entryPrice,
            livePrice: null,
            takeProfit: o.takeProfit,
            stopLoss: o.stopLoss,
            status: o.status,
            pnlUsd: null,
            roiPercent: null,
            createdAt: o.createdAt.toISOString(),
            signal: sig
              ? { timeframe: sig.timeframe, type: sig.type, score: sig.score }
              : null,
          };
        }),
        closedPnl: [],
        syncedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const creds = {
    apiKey: cfg.bybitApiKey,
    apiSecret: cfg.bybitApiSecret,
    testnet: cfg.bybitTestnet,
  };

  const [balRes, openPositions, closedPnl] = await Promise.all([
    getBybitWalletBalance(creds),
    getBybitOpenPositions(creds),
    getBybitClosedPnl(creds, 30),
  ]);

  if (!balRes.ok || !balRes.balance) {
    return NextResponse.json(
      {
        connected: false,
        demoMode: false,
        testnet: cfg.bybitTestnet,
        error: balRes.error || "No se pudo consultar el saldo en vivo de Bybit.",
        account: null,
        positions: [],
        followedOrders: [],
        closedPnl: [],
        syncedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // Match each live Bybit open position with the most recent followed QuantDesk order for (symbol, side)
  const submittedOrders = orders.filter((o) => o.status === "SUBMITTED");

  const positions = openPositions.map((pos: BybitPositionInfo) => {
    const matchedOrder = submittedOrders.find(
      (o) => o.symbol === pos.symbol && o.side === pos.side,
    );
    const sig = matchedOrder?.signalId ? signalById.get(matchedOrder.signalId) : null;
    const isShort = pos.side === "Sell";

    return {
      key: `${pos.symbol}-${pos.side}`,
      orderId: matchedOrder?.id ?? null,
      symbol: pos.symbol,
      side: pos.side as "Buy" | "Sell",
      direction: isShort ? "SHORT" : "LONG",
      size: pos.size,
      qtyStr: String(pos.size),
      // Strictly the user's REAL execution entry price from Bybit (never the old signal alert price!)
      entryPrice: pos.avgPrice,
      markPrice: pos.markPrice,
      positionValue: Number(pos.positionValue.toFixed(2)),
      marginUsd: Number(pos.positionIM.toFixed(2)),
      leverage: pos.leverage,
      unrealisedPnl: Number(pos.unrealisedPnl.toFixed(4)),
      roiPercent: Number(pos.roiPercent.toFixed(2)),
      takeProfit: pos.takeProfit ?? matchedOrder?.takeProfit ?? null,
      stopLoss: pos.stopLoss ?? matchedOrder?.stopLoss ?? null,
      liqPrice: pos.liqPrice,
      openedAt:
        matchedOrder?.createdAt.toISOString() ??
        (pos.updatedTime
          ? new Date(pos.updatedTime).toISOString()
          : pos.createdTime
            ? new Date(pos.createdTime).toISOString()
            : null),
      followedSignal: sig
        ? {
            id: sig.id,
            timeframe: sig.timeframe,
            type: sig.type,
            score: sig.score,
            signalEntryPrice: sig.entryPrice,
          }
        : null,
    };
  });

  // Compute precise combined active margin & combined live unrealized PnL
  const positionsMarginSum = positions.reduce((acc, p) => acc + p.marginUsd, 0);
  const positionsUnrealisedSum = positions.reduce((acc, p) => acc + p.unrealisedPnl, 0);

  const marginInUse =
    positionsMarginSum > 0 ? positionsMarginSum : balRes.balance.marginInUse;
  const unrealizedPnl =
    positions.length > 0 ? positionsUnrealisedSum : balRes.balance.unrealizedPnl;

  // Build followed alerts ledger: PnL strictly calculated from when the user entered!
  const matchedOpenOrderIds = new Set(
    positions.map((p) => p.orderId).filter((id): id is string => Boolean(id)),
  );

  const followedOrders = orders.map((o) => {
    const sig = o.signalId ? signalById.get(o.signalId) : null;
    const isShort = o.side === "Sell";
    const direction = isShort ? "SHORT" : "LONG";

    if (o.status === "FAILED") {
      return {
        id: o.id,
        symbol: o.symbol,
        side: o.side,
        direction,
        marginUsd: o.marginUsd,
        leverage: o.leverage,
        notionalUsd: o.notionalUsd,
        qty: o.qty,
        entryPrice: o.entryPrice,
        livePrice: null as number | null,
        exitPrice: null as number | null,
        takeProfit: o.takeProfit,
        stopLoss: o.stopLoss,
        status: "FAILED" as const,
        error: o.error,
        pnlUsd: null as number | null,
        roiPercent: null as number | null,
        createdAt: o.createdAt.toISOString(),
        signal: sig
          ? { timeframe: sig.timeframe, type: sig.type, score: sig.score }
          : null,
      };
    }

    // 1. Is it currently open on Bybit?
    if (matchedOpenOrderIds.has(o.id)) {
      const livePos = positions.find((p) => p.orderId === o.id)!;
      return {
        id: o.id,
        symbol: o.symbol,
        side: o.side,
        direction,
        marginUsd: livePos.marginUsd,
        leverage: livePos.leverage,
        notionalUsd: livePos.positionValue,
        qty: String(livePos.size),
        entryPrice: livePos.entryPrice,
        livePrice: livePos.markPrice,
        exitPrice: null as number | null,
        takeProfit: livePos.takeProfit,
        stopLoss: livePos.stopLoss,
        status: "OPEN" as const,
        error: null,
        pnlUsd: livePos.unrealisedPnl,
        roiPercent: livePos.roiPercent,
        createdAt: o.createdAt.toISOString(),
        signal: sig
          ? { timeframe: sig.timeframe, type: sig.type, score: sig.score }
          : null,
      };
    }

    // 2. Otherwise check if it closed in Bybit closed-pnl after order creation
    const orderMs = o.createdAt.getTime();
    const matchedClose = closedPnl.find(
      (c) =>
        c.symbol === o.symbol &&
        c.side === direction &&
        c.updatedTime >= orderMs - 60_000,
    );

    if (matchedClose) {
      const roi = o.marginUsd > 0 ? (matchedClose.closedPnl / o.marginUsd) * 100 : 0;
      return {
        id: o.id,
        symbol: o.symbol,
        side: o.side,
        direction,
        marginUsd: o.marginUsd,
        leverage: o.leverage,
        notionalUsd: o.notionalUsd,
        qty: o.qty,
        entryPrice: matchedClose.avgEntryPrice || o.entryPrice,
        livePrice: null as number | null,
        exitPrice: matchedClose.avgExitPrice,
        takeProfit: o.takeProfit,
        stopLoss: o.stopLoss,
        status: o.status === "CLOSED_INVALIDATED" ? ("CLOSED_INVALIDATED" as const) : ("CLOSED" as const),
        error: null,
        pnlUsd: Number(matchedClose.closedPnl.toFixed(4)),
        roiPercent: Number(roi.toFixed(2)),
        createdAt: o.createdAt.toISOString(),
        signal: sig
          ? { timeframe: sig.timeframe, type: sig.type, score: sig.score }
          : null,
      };
    }

    return {
      id: o.id,
      symbol: o.symbol,
      side: o.side,
      direction,
      marginUsd: o.marginUsd,
      leverage: o.leverage,
      notionalUsd: o.notionalUsd,
      qty: o.qty,
      entryPrice: o.entryPrice,
      livePrice: null as number | null,
      exitPrice: null as number | null,
      takeProfit: o.takeProfit,
      stopLoss: o.stopLoss,
      status: o.status === "CLOSED_INVALIDATED" ? ("CLOSED_INVALIDATED" as const) : ("CLOSED" as const),
      error: null,
      pnlUsd: null as number | null,
      roiPercent: null as number | null,
      createdAt: o.createdAt.toISOString(),
      signal: sig
        ? { timeframe: sig.timeframe, type: sig.type, score: sig.score }
        : null,
    };
  });

  return NextResponse.json(
    {
      connected: true,
      demoMode: false,
      testnet: cfg.bybitTestnet,
      account: {
        accountType: balRes.balance.accountType,
        totalEquity: Number(balRes.balance.totalEquity.toFixed(2)),
        walletBalance: Number(balRes.balance.walletBalance.toFixed(2)),
        availableBalance: Number(balRes.balance.availableBalance.toFixed(2)),
        marginInUse: Number(marginInUse.toFixed(2)),
        unrealizedPnl: Number(unrealizedPnl.toFixed(4)),
        unrealizedRoiPercent:
          marginInUse > 0
            ? Number(((unrealizedPnl / marginInUse) * 100).toFixed(2))
            : 0,
      },
      positions,
      followedOrders,
      closedPnl,
      syncedAt: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
