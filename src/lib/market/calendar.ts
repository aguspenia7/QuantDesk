import { TtlCache } from "./cache";

export interface EarningsCalendarInfo {
  symbol: string;
  earningsDate: string | null; // ISO date YYYY-MM-DD
  daysUntil: number | null;
  isImminent: boolean; // <= 7 days away
  label: string | null;
}

export interface MacroCalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  daysUntil: number;
  impact: "CRITICAL" | "HIGH";
  category: "FOMC" | "CPI" | "NFP";
}

const earningsCache = new TtlCache<EarningsCalendarInfo>("yahoo-earnings-calendar", 12 * 3600_000);

// Scheduled US Macro High-Impact Events (FOMC Rate Decisions & US CPI Releases — 2026 & 2027)
const SCHEDULED_MACRO_EVENTS: Array<{
  title: string;
  date: string;
  impact: "CRITICAL" | "HIGH";
  category: "FOMC" | "CPI" | "NFP";
}> = [
  { title: "Inflación EE. UU. (CPI)", date: "2027-01-13", impact: "CRITICAL", category: "CPI" },
  { title: "Decisión de Tasas FED (FOMC)", date: "2027-01-27", impact: "CRITICAL", category: "FOMC" },
  { title: "Empleo EE. UU. (NFP)", date: "2027-02-05", impact: "HIGH", category: "NFP" },
  { title: "Inflación EE. UU. (CPI)", date: "2027-02-10", impact: "CRITICAL", category: "CPI" },
  { title: "Inflación EE. UU. (CPI)", date: "2027-03-10", impact: "CRITICAL", category: "CPI" },
  { title: "Decisión de Tasas FED (FOMC)", date: "2027-03-17", impact: "CRITICAL", category: "FOMC" },
  { title: "Inflación EE. UU. (CPI)", date: "2027-04-14", impact: "CRITICAL", category: "CPI" },
  { title: "Decisión de Tasas FED (FOMC)", date: "2027-04-28", impact: "CRITICAL", category: "FOMC" },
  { title: "Decisión de Tasas FED (FOMC)", date: "2027-06-16", impact: "CRITICAL", category: "FOMC" },
  { title: "Decisión de Tasas FED (FOMC)", date: "2027-07-28", impact: "CRITICAL", category: "FOMC" },
];

export function getUpcomingMacroEvents(windowDays = 30): MacroCalendarEvent[] {
  const now = new Date();
  const todayMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const out: MacroCalendarEvent[] = [];
  for (const ev of SCHEDULED_MACRO_EVENTS) {
    const evMs = Date.parse(`${ev.date}T00:00:00Z`);
    if (Number.isNaN(evMs)) continue;
    const daysUntil = Math.round((evMs - todayMidnight) / 86_400_000);
    if (daysUntil >= 0 && daysUntil <= windowDays) {
      out.push({
        id: `${ev.category}-${ev.date}`,
        title: ev.title,
        date: ev.date,
        daysUntil,
        impact: ev.impact,
        category: ev.category,
      });
    }
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil).slice(0, 4);
}

/**
 * Fetches next official Earnings Date for a US stock ticker from Yahoo Finance (free, cached 12h).
 * Gracefully degrades to null if Yahoo rate-limits or for non-equity symbols (Crypto / ETFs).
 */
export async function fetchNextEarningsDate(symbol: string): Promise<EarningsCalendarInfo> {
  const clean = symbol
    .trim()
    .toUpperCase()
    .replace(/(-PERP|\.CEDEAR)$/i, "");

  const empty: EarningsCalendarInfo = {
    symbol: clean,
    earningsDate: null,
    daysUntil: null,
    isImminent: false,
    label: null,
  };

  if (clean.endsWith("USDT") || clean === "SPY" || clean === "QQQ") {
    return empty;
  }

  const cached = earningsCache.get(clean);
  if (cached) return cached;

  try {
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(clean)}?modules=calendarEvents`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        Accept: "application/json",
      },
    });

    if (res.ok) {
      const json = (await res.json()) as {
        quoteSummary?: {
          result?: Array<{
            calendarEvents?: {
              earnings?: {
                earningsDate?: Array<{ raw?: number; fmt?: string }>;
              };
            };
          }>;
        };
      };

      const dates = json.quoteSummary?.result?.[0]?.calendarEvents?.earnings?.earningsDate ?? [];
      const first = dates[0];
      if (first?.raw) {
        const now = new Date();
        const todayMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        const targetDate = new Date(first.raw * 1000);
        const isoDate = first.fmt || targetDate.toISOString().slice(0, 10);
        const targetMidnight = Date.UTC(
          targetDate.getUTCFullYear(),
          targetDate.getUTCMonth(),
          targetDate.getUTCDate(),
        );
        const daysUntil = Math.round((targetMidnight - todayMidnight) / 86_400_000);

        if (daysUntil >= 0 && daysUntil <= 95) {
          const label =
            daysUntil === 0
              ? `Balance ${clean} HOY`
              : daysUntil === 1
                ? `Balance ${clean} MAÑANA`
                : `Balance ${clean} en ${daysUntil} días (${isoDate})`;

          const info: EarningsCalendarInfo = {
            symbol: clean,
            earningsDate: isoDate,
            daysUntil,
            isImminent: daysUntil <= 7,
            label,
          };
          earningsCache.set(clean, info);
          return info;
        }
      }
    }
  } catch {
    // Graceful degradation
  }

  earningsCache.set(clean, empty, 2 * 3600_000);
  return empty;
}
