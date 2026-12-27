import crypto from "crypto";

export interface BybitCredentials {
  apiKey: string;
  apiSecret: string;
  testnet: boolean;
}

export interface BybitInstrumentInfo {
  symbol: string;
  tickSize: string;
  qtyStep: string;
  minOrderQty: number;
  minNotionalValue: number;
  maxLeverage: number;
  lastPrice: number;
}

export interface BybitBalanceInfo {
  accountType: string;
  totalEquity: number;
  walletBalance: number;
  availableBalance: number;
  marginInUse: number;
  unrealizedPnl: number;
}

export interface BybitPositionInfo {
  symbol: string;
  side: "Buy" | "Sell" | string;
  size: number;
  avgPrice: number;
  markPrice: number;
  positionValue: number;
  positionIM: number;
  leverage: number;
  unrealisedPnl: number;
  roiPercent: number;
  takeProfit: number | null;
  stopLoss: number | null;
  liqPrice: number | null;
  createdTime: number | null;
  updatedTime: number | null;
}

export interface BybitClosedPnlInfo {
  id: string;
  symbol: string;
  side: string;
  qty: number;
  avgEntryPrice: number;
  avgExitPrice: number;
  closedPnl: number;
  leverage: number;
  createdTime: number;
  updatedTime: number;
}

function getBaseUrl(testnet: boolean): string {
  return testnet ? "https://api-testnet.bybit.com" : "https://api.bybit.com";
}

function signBybitRequest(
  creds: BybitCredentials,
  timestamp: string,
  recvWindow: string,
  payload: string,
): string {
  const prehash = `${timestamp}${creds.apiKey}${recvWindow}${payload}`;
  return crypto
    .createHmac("sha256", creds.apiSecret)
    .update(prehash)
    .digest("hex");
}

async function bybitPrivateRequest<T>(
  creds: BybitCredentials,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, unknown>,
): Promise<{ ok: boolean; retCode: number; retMsg: string; result?: T }> {
  const baseUrl = getBaseUrl(creds.testnet);
  const timestamp = Date.now().toString();
  const recvWindow = "5000";

  let url = `${baseUrl}${path}`;
  let payload = "";
  let body: string | undefined;

  if (method === "GET") {
    const qs = new URLSearchParams();
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) qs.set(k, String(v));
      }
    }
    payload = qs.toString();
    if (payload) url += `?${payload}`;
  } else {
    payload = JSON.stringify(params ?? {});
    body = payload;
  }

  const sign = signBybitRequest(creds, timestamp, recvWindow, payload);

  const res = await fetch(url, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    headers: {
      "X-BAPI-API-KEY": creds.apiKey,
      "X-BAPI-TIMESTAMP": timestamp,
      "X-BAPI-RECV-WINDOW": recvWindow,
      "X-BAPI-SIGN": sign,
      "Content-Type": "application/json",
    },
    body,
  });

  const json = (await res.json()) as {
    retCode?: number;
    retMsg?: string;
    result?: T;
  };
  const retCode = typeof json.retCode === "number" ? json.retCode : -1;
  return {
    ok: res.ok && retCode === 0,
    retCode,
    retMsg: json.retMsg || `HTTP ${res.status}`,
    result: json.result,
  };
}

export function getStepDecimals(stepStr: string): number {
  const normalized = stepStr.trim();
  if (!normalized.includes(".")) return 0;
  const trimmed = normalized.replace(/0+$/, "");
  const parts = trimmed.split(".");
  return parts[1] ? parts[1].length : 0;
}

export function roundToStep(
  value: number,
  stepStr: string,
  mode: "floor" | "nearest" = "nearest",
): string {
  const step = Number(stepStr);
  if (!Number.isFinite(step) || step <= 0) return value.toFixed(4);
  const decimals = getStepDecimals(stepStr);
  const factor = Math.pow(10, decimals);
  const steps = mode === "floor" ? Math.floor((value + 1e-12) / step) : Math.round(value / step);
  const rounded = Math.round(steps * step * factor) / factor;
  return rounded.toFixed(decimals);
}

export async function getBybitInstrumentInfo(
  symbol: string,
  testnet = false,
): Promise<BybitInstrumentInfo | null> {
  const clean = symbol.trim().toUpperCase();
  const baseUrl = getBaseUrl(testnet);

  // Support Equity Perpetuals ("NVDA-PERP" -> probe Bybit linear symbols NVDAUSDT / NVDAXUSDT)
  const isEquityPerp = clean.endsWith("-PERP");
  const baseTicker = isEquityPerp ? clean.replace(/-PERP$/, "") : clean;
  const candidates = isEquityPerp
    ? [`${baseTicker}USDT`, `${baseTicker}XUSDT`, `${baseTicker}USD`]
    : [clean];

  for (const candidate of candidates) {
    try {
      const [instRes, tickerRes] = await Promise.all([
        fetch(
          `${baseUrl}/v5/market/instruments-info?category=linear&symbol=${encodeURIComponent(candidate)}`,
          { cache: "no-store", signal: AbortSignal.timeout(7_000) },
        ),
        fetch(
          `${baseUrl}/v5/market/tickers?category=linear&symbol=${encodeURIComponent(candidate)}`,
          { cache: "no-store", signal: AbortSignal.timeout(7_000) },
        ),
      ]);

      if (instRes.ok && tickerRes.ok) {
        const instJson = (await instRes.json()) as {
          result?: {
            list?: Array<{
              symbol: string;
              priceFilter?: { tickSize?: string };
              lotSizeFilter?: {
                minOrderQty?: string;
                qtyStep?: string;
                minNotionalValue?: string;
              };
              leverageFilter?: { maxLeverage?: string };
            }>;
          };
        };

        const tickerJson = (await tickerRes.json()) as {
          result?: { list?: Array<{ lastPrice?: string; markPrice?: string }> };
        };

        const inst = instJson.result?.list?.[0];
        const ticker = tickerJson.result?.list?.[0];
        if (inst && ticker) {
          const lastPrice = Number(ticker.lastPrice || ticker.markPrice || 0);
          if (Number.isFinite(lastPrice) && lastPrice > 0) {
            return {
              symbol: inst.symbol,
              tickSize: inst.priceFilter?.tickSize || "0.01",
              qtyStep: inst.lotSizeFilter?.qtyStep || "0.01",
              minOrderQty: Number(inst.lotSizeFilter?.minOrderQty || 0.01),
              minNotionalValue: Number(inst.lotSizeFilter?.minNotionalValue || 5),
              maxLeverage: Math.floor(Number(inst.leverageFilter?.maxLeverage || 25)),
              lastPrice,
            };
          }
        }
      }
    } catch {
      // Try next candidate
    }
  }

  // Fallback for cloud geo-block or Bybit TradFi equity perpetuals (price via Binance or Yahoo Finance)
  try {
    if (isEquityPerp) {
      const yRes = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(baseTicker)}?interval=1d&range=5d`,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(6_000),
          headers: { "User-Agent": "Mozilla/5.0" },
        },
      );
      if (yRes.ok) {
        const yJson = (await yRes.json()) as {
          chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
        };
        const px = Number(yJson.chart?.result?.[0]?.meta?.regularMarketPrice || 0);
        if (Number.isFinite(px) && px > 0) {
          return {
            symbol: `${baseTicker}USDT`,
            tickSize: "0.01",
            qtyStep: "0.01",
            minOrderQty: 0.01,
            minNotionalValue: 5,
            maxLeverage: 20,
            lastPrice: px,
          };
        }
      }
    } else {
      const fallbackRes = await fetch(
        `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(clean)}`,
        { cache: "no-store", signal: AbortSignal.timeout(6_000) },
      );
      if (fallbackRes.ok) {
        const fb = (await fallbackRes.json()) as { price?: string };
        const px = Number(fb.price || 0);
        if (Number.isFinite(px) && px > 0) {
          const tickSize = px >= 1000 ? "0.1" : px >= 10 ? "0.01" : "0.001";
          const qtyStep = px >= 10000 ? "0.001" : px >= 100 ? "0.01" : "0.1";
          return {
            symbol: clean,
            tickSize,
            qtyStep,
            minOrderQty: Number(qtyStep),
            minNotionalValue: 5,
            maxLeverage: 50,
            lastPrice: px,
          };
        }
      }
    }
  } catch {
    // Ignore fallback error
  }
  return null;
}

function safeNum(val: string | number | undefined | null, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export async function getBybitWalletBalance(
  creds: BybitCredentials,
): Promise<{ ok: boolean; balance?: BybitBalanceInfo; error?: string }> {
  const res = await bybitPrivateRequest<{
    list?: Array<{
      accountType?: string;
      totalEquity?: string;
      totalWalletBalance?: string;
      totalAvailableBalance?: string;
      totalInitialMargin?: string;
      totalPerpUPL?: string;
      coin?: Array<{
        coin?: string;
        equity?: string;
        availableToWithdraw?: string;
        walletBalance?: string;
        totalPositionIM?: string;
        totalOrderIM?: string;
        unrealisedPnl?: string;
      }>;
    }>;
  }>(creds, "GET", "/v5/account/wallet-balance", {
    accountType: "UNIFIED",
    coin: "USDT",
  });

  if (!res.ok) {
    return { ok: false, error: `${res.retMsg} (code ${res.retCode})` };
  }

  const acc = res.result?.list?.[0];
  const usdt = acc?.coin?.find((c) => c.coin === "USDT");

  const totalEquity = safeNum(acc?.totalEquity ?? usdt?.equity, 0);
  const walletBalance = safeNum(usdt?.walletBalance ?? acc?.totalWalletBalance, totalEquity);
  const unrealizedPnl = safeNum(acc?.totalPerpUPL ?? usdt?.unrealisedPnl, 0);
  const rawMarginInUse = safeNum(
    usdt?.totalPositionIM ?? acc?.totalInitialMargin,
    0,
  );
  const orderMargin = safeNum(usdt?.totalOrderIM, 0);
  const apiAvail = safeNum(acc?.totalAvailableBalance, -1);
  const usdtFreeEst = Math.max(0, walletBalance + unrealizedPnl - rawMarginInUse - orderMargin);
  const availableBalance =
    apiAvail > 0
      ? apiAvail
      : Math.max(safeNum(usdt?.availableToWithdraw, 0), usdtFreeEst);

  return {
    ok: true,
    balance: {
      accountType: acc?.accountType || "UNIFIED",
      totalEquity,
      walletBalance,
      availableBalance,
      marginInUse: rawMarginInUse,
      unrealizedPnl,
    },
  };
}

export async function getBybitOpenPositions(
  creds: BybitCredentials,
): Promise<BybitPositionInfo[]> {
  const res = await bybitPrivateRequest<{
    list?: Array<{
      symbol: string;
      side: string;
      size: string;
      avgPrice: string;
      markPrice: string;
      positionValue: string;
      positionIM?: string;
      leverage: string;
      unrealisedPnl: string;
      takeProfit: string;
      stopLoss: string;
      liqPrice?: string;
      createdTime?: string;
      updatedTime?: string;
    }>;
  }>(creds, "GET", "/v5/position/list", {
    category: "linear",
    settleCoin: "USDT",
  });

  if (!res.ok || !res.result?.list) return [];

  return res.result.list
    .filter((p) => safeNum(p.size) > 0)
    .map((p) => {
      const size = safeNum(p.size);
      const avgPrice = safeNum(p.avgPrice);
      const markPrice = safeNum(p.markPrice, avgPrice);
      const leverage = Math.max(1, safeNum(p.leverage, 1));
      const positionValue = safeNum(p.positionValue, size * markPrice);
      const rawIM = safeNum(p.positionIM, 0);
      const positionIM = rawIM > 0 ? rawIM : positionValue / leverage;
      const unrealisedPnl = safeNum(p.unrealisedPnl, 0);
      const roiPercent = positionIM > 0 ? (unrealisedPnl / positionIM) * 100 : 0;
      const tp = safeNum(p.takeProfit, 0);
      const sl = safeNum(p.stopLoss, 0);
      const liq = safeNum(p.liqPrice, 0);
      const created = safeNum(p.createdTime, 0);
      const updated = safeNum(p.updatedTime, 0);

      return {
        symbol: p.symbol,
        side: p.side,
        size,
        avgPrice,
        markPrice,
        positionValue,
        positionIM,
        leverage,
        unrealisedPnl,
        roiPercent,
        takeProfit: tp > 0 ? tp : null,
        stopLoss: sl > 0 ? sl : null,
        liqPrice: liq > 0 ? liq : null,
        createdTime: created > 0 ? created : null,
        updatedTime: updated > 0 ? updated : null,
      };
    });
}

export async function getBybitClosedPnl(
  creds: BybitCredentials,
  limit = 30,
): Promise<BybitClosedPnlInfo[]> {
  const res = await bybitPrivateRequest<{
    list?: Array<{
      orderId?: string;
      symbol: string;
      side: string;
      qty: string;
      avgEntryPrice: string;
      avgExitPrice: string;
      closedPnl: string;
      leverage?: string;
      createdTime?: string;
      updatedTime?: string;
    }>;
  }>(creds, "GET", "/v5/position/closed-pnl", {
    category: "linear",
    limit: Math.min(50, Math.max(1, limit)),
  });

  if (!res.ok || !res.result?.list) return [];

  return res.result.list.map((row, idx) => ({
    id: row.orderId || `${row.symbol}-${row.updatedTime || idx}`,
    symbol: row.symbol,
    // In Bybit closed-pnl, `side` is the closing order side ("Sell" means a LONG was closed, "Buy" means a SHORT was closed)
    side: row.side === "Sell" ? "LONG" : "SHORT",
    qty: safeNum(row.qty),
    avgEntryPrice: safeNum(row.avgEntryPrice),
    avgExitPrice: safeNum(row.avgExitPrice),
    closedPnl: safeNum(row.closedPnl),
    leverage: Math.max(1, safeNum(row.leverage, 1)),
    createdTime: safeNum(row.createdTime, Date.now()),
    updatedTime: safeNum(row.updatedTime, Date.now()),
  }));
}

export async function setBybitLeverage(
  creds: BybitCredentials,
  symbol: string,
  leverage: number,
): Promise<{ ok: boolean; error?: string }> {
  const levStr = String(Math.max(1, Math.floor(leverage)));
  const res = await bybitPrivateRequest(creds, "POST", "/v5/position/set-leverage", {
    category: "linear",
    symbol: symbol.trim().toUpperCase(),
    buyLeverage: levStr,
    sellLeverage: levStr,
  });

  if (res.ok || res.retCode === 110043) {
    return { ok: true };
  }
  return { ok: false, error: `${res.retMsg} (code ${res.retCode})` };
}

export async function placeBybitLinearMarketOrder(
  creds: BybitCredentials,
  params: {
    symbol: string;
    side: "Buy" | "Sell";
    qty: string;
    takeProfit?: string;
    stopLoss?: string;
    reduceOnly?: boolean;
  },
): Promise<{ ok: boolean; orderId?: string; error?: string }> {
  const body: Record<string, unknown> = {
    category: "linear",
    symbol: params.symbol.trim().toUpperCase(),
    side: params.side,
    orderType: "Market",
    qty: params.qty,
  };

  if (params.reduceOnly) {
    body.reduceOnly = true;
  }
  if (params.takeProfit) {
    body.takeProfit = params.takeProfit;
    body.tpTriggerBy = "MarkPrice";
  }
  if (params.stopLoss) {
    body.stopLoss = params.stopLoss;
    body.slTriggerBy = "MarkPrice";
  }

  const res = await bybitPrivateRequest<{ orderId?: string }>(
    creds,
    "POST",
    "/v5/order/create",
    body,
  );

  if (!res.ok) {
    return { ok: false, error: `${res.retMsg} (code ${res.retCode})` };
  }
  return { ok: true, orderId: res.result?.orderId };
}

export async function closeBybitLinearPosition(
  creds: BybitCredentials,
  params: {
    symbol: string;
    positionSide: "Buy" | "Sell";
    qty: string;
  },
): Promise<{ ok: boolean; orderId?: string; error?: string }> {
  const closingSide: "Buy" | "Sell" = params.positionSide === "Buy" ? "Sell" : "Buy";
  return placeBybitLinearMarketOrder(creds, {
    symbol: params.symbol,
    side: closingSide,
    qty: params.qty,
    reduceOnly: true,
  });
}
