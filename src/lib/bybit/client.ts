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
  availableBalance: number;
  unrealizedPnl: number;
}

export interface BybitPositionInfo {
  symbol: string;
  side: string;
  size: number;
  avgPrice: number;
  markPrice: number;
  leverage: string;
  unrealisedPnl: number;
  takeProfit: string;
  stopLoss: string;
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

export function roundToStep(value: number, stepStr: string, mode: "floor" | "nearest" = "nearest"): string {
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

  const [instRes, tickerRes] = await Promise.all([
    fetch(
      `${baseUrl}/v5/market/instruments-info?category=linear&symbol=${encodeURIComponent(clean)}`,
      { cache: "no-store", signal: AbortSignal.timeout(8_000) },
    ),
    fetch(
      `${baseUrl}/v5/market/tickers?category=linear&symbol=${encodeURIComponent(clean)}`,
      { cache: "no-store", signal: AbortSignal.timeout(8_000) },
    ),
  ]);

  if (!instRes.ok || !tickerRes.ok) {
    // Cloud geo-block fallback (e.g. US serverless regions for Demo Simulator)
    try {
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
    } catch {
      // Ignore fallback error
    }
    return null;
  }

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
  if (!inst || !ticker) return null;

  const lastPrice = Number(ticker.lastPrice || ticker.markPrice || 0);
  if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;

  return {
    symbol: inst.symbol,
    tickSize: inst.priceFilter?.tickSize || "0.01",
    qtyStep: inst.lotSizeFilter?.qtyStep || "0.01",
    minOrderQty: Number(inst.lotSizeFilter?.minOrderQty || 0.01),
    minNotionalValue: Number(inst.lotSizeFilter?.minNotionalValue || 5),
    maxLeverage: Math.floor(Number(inst.leverageFilter?.maxLeverage || 50)),
    lastPrice,
  };
}

export async function getBybitWalletBalance(
  creds: BybitCredentials,
): Promise<{ ok: boolean; balance?: BybitBalanceInfo; error?: string }> {
  const res = await bybitPrivateRequest<{
    list?: Array<{
      accountType?: string;
      totalEquity?: string;
      totalAvailableBalance?: string;
      totalPerpUPL?: string;
      coin?: Array<{
        coin?: string;
        equity?: string;
        availableToWithdraw?: string;
        walletBalance?: string;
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

  const totalEquity = Number(acc?.totalEquity ?? usdt?.equity ?? 0);
  const availableBalance = Number(
    acc?.totalAvailableBalance ?? usdt?.availableToWithdraw ?? usdt?.walletBalance ?? 0,
  );
  const unrealizedPnl = Number(acc?.totalPerpUPL ?? usdt?.unrealisedPnl ?? 0);

  return {
    ok: true,
    balance: {
      accountType: acc?.accountType || "UNIFIED",
      totalEquity: Number.isFinite(totalEquity) ? totalEquity : 0,
      availableBalance: Number.isFinite(availableBalance) ? availableBalance : 0,
      unrealizedPnl: Number.isFinite(unrealizedPnl) ? unrealizedPnl : 0,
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
      leverage: string;
      unrealisedPnl: string;
      takeProfit: string;
      stopLoss: string;
    }>;
  }>(creds, "GET", "/v5/position/list", {
    category: "linear",
    settleCoin: "USDT",
  });

  if (!res.ok || !res.result?.list) return [];

  return res.result.list
    .filter((p) => Number(p.size) > 0)
    .map((p) => ({
      symbol: p.symbol,
      side: p.side,
      size: Number(p.size),
      avgPrice: Number(p.avgPrice),
      markPrice: Number(p.markPrice),
      leverage: p.leverage,
      unrealisedPnl: Number(p.unrealisedPnl),
      takeProfit: p.takeProfit,
      stopLoss: p.stopLoss,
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

  // 110043 = leverage not modified (already at requested leverage) -> treat as success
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
  },
): Promise<{ ok: boolean; orderId?: string; error?: string }> {
  const body: Record<string, unknown> = {
    category: "linear",
    symbol: params.symbol.trim().toUpperCase(),
    side: params.side,
    orderType: "Market",
    qty: params.qty,
  };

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
