import { EventEmitter } from "events";

export interface SignalHistoricalEdge {
  winRate: number;
  totalReturnPct: number;
  profitFactor: number;
  totalTrades: number;
  periodDays: number;
  grade: "A+" | "A" | "B" | "C" | "POOR";
}

export interface SignalEventPayload {
  id: string;
  symbol: string;
  market: string;
  timeframe: string;
  type: string;
  status: string;
  score: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  exitPrice?: number | null;
  pnlPercent?: number | null;
  currency: string;
  reasons: string[];
  historicalEdge?: SignalHistoricalEdge | null;
  createdAt: string;
}

export interface WhaleEventPayload {
  id: string;
  category: string;
  whaleId: string;
  whaleName: string;
  symbol: string;
  assetName: string;
  action: string;
  instrument: string;
  usdValue: number;
  summary: string;
  occurredAt: string;
}

export interface NewsEventPayload {
  id: string;
  market: string;
  symbol: string;
  assetLabel: string;
  shortHeadline: string;
  originalTitle: string;
  source: string;
  url: string;
  impact: "CRITICAL" | "HIGH" | "NORMAL";
  sentiment: "BULLISH" | "BEARISH" | "NEUTRAL";
  eventTag: string | null;
  publishedAt: string;
}

export interface PriceAlertEventPayload {
  id: string;
  symbol: string;
  displayName: string;
  direction: "ABOVE" | "BELOW";
  targetPrice: number;
  triggeredPrice: number;
  currency: string;
  note: string | null;
  triggeredAt: string;
}

export type TerminalEvent =
  | { kind: "signal_created"; data: SignalEventPayload }
  | { kind: "signal_closed"; data: SignalEventPayload }
  | { kind: "whale_alert"; data: WhaleEventPayload }
  | { kind: "news_alert"; data: NewsEventPayload }
  | { kind: "price_alert"; data: PriceAlertEventPayload }
  | { kind: "engine_status"; data: { lastScanAt?: string; lastTrackAt?: string; createdCount?: number; closedCount?: number } };

const globalBus = globalThis as unknown as {
  __quantEventBus?: EventEmitter;
};

export const eventBus: EventEmitter =
  globalBus.__quantEventBus ?? new EventEmitter();

eventBus.setMaxListeners(50);

if (!globalBus.__quantEventBus) {
  globalBus.__quantEventBus = eventBus;
}

export function publishTerminalEvent(event: TerminalEvent): void {
  eventBus.emit("terminal-event", event);
}
