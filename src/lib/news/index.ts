import crypto from "crypto";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { NewsEventPayload, publishTerminalEvent } from "@/lib/engine/event-bus";
import { classifyNewsHeadline } from "./classifier";
import { translateHeadlinesToSpanish } from "./translate";

export interface RawNewsArticle {
  externalKey: string;
  market: "CRYPTO" | "USA" | "MACRO";
  symbol: string;
  assetLabel: string;
  shortHeadline: string;
  originalTitle: string;
  source: string;
  url: string;
  impact: "CRITICAL" | "HIGH" | "NORMAL";
  sentiment: "BULLISH" | "BEARISH" | "NEUTRAL";
  eventTag: string | null;
  publishedAt: Date;
}

const RSS_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; QuantDeskWire/1.0)",
  Accept: "application/rss+xml, application/xml, text/xml, application/json",
};

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}

function hashKey(prefix: string, titleOrUrl: string): string {
  const h = crypto
    .createHash("sha1")
    .update(titleOrUrl.toLowerCase().trim())
    .digest("hex")
    .slice(0, 18);
  return `${prefix}:${h}`;
}

function parseRssItems(
  xml: string,
  defaultSource: string,
  hintMarket: "CRYPTO" | "USA",
  prefix: string,
  maxItems = 20,
): RawNewsArticle[] {
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const out: RawNewsArticle[] = [];
  let match: RegExpExecArray | null;

  while ((match = itemRe.exec(xml)) !== null && out.length < maxItems) {
    const block = match[1];
    const title = extractTag(block, "title");
    const link = extractTag(block, "link");
    const pubDateStr = extractTag(block, "pubDate");
    const sourceTag = extractTag(block, "source") || defaultSource;

    if (!title || !link) continue;
    const parsedDate = pubDateStr ? new Date(pubDateStr) : new Date();
    const publishedAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    const classified = classifyNewsHeadline(title, hintMarket);
    out.push({
      externalKey: hashKey(prefix, title),
      market: classified.market,
      symbol: classified.symbol,
      assetLabel: classified.assetLabel,
      shortHeadline: classified.shortHeadline,
      originalTitle: title,
      source: sourceTag,
      url: link,
      impact: classified.impact,
      sentiment: classified.sentiment,
      eventTag: classified.eventTag,
      publishedAt,
    });
  }

  return out;
}

async function fetchCryptoNews(): Promise<RawNewsArticle[]> {
  const articles: RawNewsArticle[] = [];

  // 1. CryptoCompare Public News JSON API (fast, free, rich metadata)
  try {
    const res = await fetch("https://min-api.cryptocompare.com/data/v2/news/?lang=EN", {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        Data?: Array<{
          id?: string;
          title?: string;
          url?: string;
          source?: string;
          source_info?: { name?: string };
          categories?: string;
          published_on?: number;
        }>;
      };
      for (const item of (json.Data ?? []).slice(0, 22)) {
        if (!item.title || !item.url) continue;
        const classified = classifyNewsHeadline(item.title, "CRYPTO", item.categories);
        articles.push({
          externalKey: `CC:${item.id || hashKey("CC", item.title)}`,
          market: classified.market === "MACRO" ? "MACRO" : "CRYPTO",
          symbol: classified.symbol,
          assetLabel: classified.assetLabel,
          shortHeadline: classified.shortHeadline,
          originalTitle: item.title.trim(),
          source: item.source_info?.name || item.source || "CryptoCompare",
          url: item.url,
          impact: classified.impact,
          sentiment: classified.sentiment,
          eventTag: classified.eventTag,
          publishedAt: item.published_on
            ? new Date(item.published_on * 1000)
            : new Date(),
        });
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Cointelegraph en Español RSS (native Spanish crypto breaking news!)
  try {
    const res = await fetch("https://es.cointelegraph.com/rss", {
      headers: RSS_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const xml = await res.text();
      articles.push(...parseRssItems(xml, "Cointelegraph ES", "CRYPTO", "CTES", 14));
    }
  } catch {
    // Non-fatal
  }

  return articles;
}

async function fetchEquitiesNews(): Promise<RawNewsArticle[]> {
  const articles: RawNewsArticle[] = [];

  // 1. Google News Mercados & Acciones en Español (native Spanish financial wire!)
  try {
    const qEs = encodeURIComponent(
      '(Nvidia OR Tesla OR Apple OR Microsoft OR Amazon OR Meta OR MercadoLibre OR "Wall Street" OR "Reserva Federal" OR Bitcoin) (acciones OR CEO OR balance OR bolsa OR tasas) when:2d',
    );
    const res = await fetch(
      `https://news.google.com/rss/search?q=${qEs}&hl=es-419&gl=AR&ceid=AR:es-419`,
      {
        headers: RSS_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (res.ok) {
      const xml = await res.text();
      articles.push(...parseRssItems(xml, "Google News ES", "USA", "GNES", 18));
    }
  } catch {
    // Non-fatal
  }

  // 2. Yahoo Finance Official Multi-Ticker RSS (auto-translated to Spanish)
  try {
    const tickers = "NVDA,TSLA,AAPL,MSFT,AMZN,META,GOOGL,AMD,MELI,SPY,QQQ,KO";
    const res = await fetch(
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${tickers}&region=US&lang=en-US`,
      {
        headers: RSS_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (res.ok) {
      const xml = await res.text();
      articles.push(...parseRssItems(xml, "Yahoo Finance", "USA", "YF", 18));
    }
  } catch {
    // Non-fatal
  }

  // 3. Google News US Breaking Tech/Finance RSS (catches US CEO/SEC/Earnings fastest, auto-translated to Spanish)
  try {
    const q = encodeURIComponent(
      '(Nvidia OR Tesla OR Apple OR Microsoft OR Amazon OR Meta OR MercadoLibre OR "Federal Reserve" OR SEC) (stock OR CEO OR earnings OR rates) when:1d',
    );
    const res = await fetch(
      `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`,
      {
        headers: RSS_HEADERS,
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (res.ok) {
      const xml = await res.text();
      articles.push(...parseRssItems(xml, "Google News US", "USA", "GN", 12));
    }
  } catch {
    // Non-fatal
  }

  return articles;
}

export async function fetchAllLiveMarketNews(): Promise<RawNewsArticle[]> {
  const [cryptoNews, equityNews] = await Promise.all([
    fetchCryptoNews(),
    fetchEquitiesNews(),
  ]);

  // Deduplicate by normalized headline prefix
  const seen = new Set<string>();
  const combined: RawNewsArticle[] = [];
  for (const item of [...equityNews, ...cryptoNews]) {
    const norm = item.originalTitle.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
    if (seen.has(norm)) continue;
    seen.add(norm);
    combined.push(item);
  }

  combined.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  const topItems = combined.slice(0, 50);

  // Translate all headlines to punchy, complete Spanish (zero "..." truncation!)
  const translatedTitles = await translateHeadlinesToSpanish(
    topItems.map((item) => item.originalTitle),
  );

  for (let i = 0; i < topItems.length; i++) {
    const item = topItems[i];
    const esTitle = translatedTitles[i];
    if (!esTitle) continue;

    const prefix = item.symbol.replace(/USDT$/, "");
    // Keep critical concise Spanish summary for left-side alerts when matched, or full Spanish headline with ticker prefix
    const alreadyPrefixed = esTitle.toUpperCase().startsWith(`${prefix.toUpperCase()}:`);
    const fullSpanishWithPrefix = alreadyPrefixed ? esTitle : `${prefix}: ${esTitle}`;

    // Always store complete Spanish headline in shortHeadline (never truncated!)
    if (item.impact === "CRITICAL" && item.eventTag === "CEO") {
      // Keep super punchy CEO alert first if critical
      item.shortHeadline = item.shortHeadline;
    } else {
      item.shortHeadline = fullSpanishWithPrefix;
    }
  }

  return topItems;
}

export async function syncMarketNews(options: { notify?: boolean } = {}) {
  await ensureSqliteWal();

  const existingCount = await prisma.newsAlert.count();
  const shouldNotify = (options.notify ?? true) && existingCount > 0;

  const fetched = await fetchAllLiveMarketNews();
  const newlyCreated: NewsEventPayload[] = [];
  const nowMs = Date.now();

  for (const item of fetched) {
    try {
      const exists = await prisma.newsAlert.findUnique({
        where: { externalKey: item.externalKey },
        select: { id: true, shortHeadline: true },
      });
      if (exists) {
        // Upgrade any previously truncated or untranslated title in DB
        if (exists.shortHeadline !== item.shortHeadline) {
          await prisma.newsAlert
            .update({
              where: { id: exists.id },
              data: { shortHeadline: item.shortHeadline },
            })
            .catch(() => {});
        }
        continue;
      }

      const created = await prisma.newsAlert.create({
        data: {
          externalKey: item.externalKey,
          market: item.market,
          symbol: item.symbol,
          assetLabel: item.assetLabel,
          shortHeadline: item.shortHeadline,
          originalTitle: item.originalTitle,
          source: item.source,
          url: item.url,
          impact: item.impact,
          sentiment: item.sentiment,
          eventTag: item.eventTag,
          publishedAt: item.publishedAt,
        },
      });

      const payload: NewsEventPayload = {
        id: created.id,
        market: created.market,
        symbol: created.symbol,
        assetLabel: created.assetLabel,
        shortHeadline: created.shortHeadline,
        originalTitle: created.originalTitle,
        source: created.source,
        url: created.url,
        impact: created.impact as "CRITICAL" | "HIGH" | "NORMAL",
        sentiment: created.sentiment as "BULLISH" | "BEARISH" | "NEUTRAL",
        eventTag: created.eventTag,
        publishedAt: created.publishedAt.toISOString(),
      };

      newlyCreated.push(payload);

      // Push left-side breaking toast ONLY for fresh (< 45 min) HIGH or CRITICAL impact news!
      const isFresh = nowMs - created.publishedAt.getTime() <= 45 * 60_000;
      if (shouldNotify && isFresh && (payload.impact === "CRITICAL" || payload.impact === "HIGH")) {
        publishTerminalEvent({ kind: "news_alert", data: payload });
      }
    } catch {
      // Ignore duplicate race
    }
  }

  return {
    fetchedCount: fetched.length,
    createdCount: newlyCreated.length,
    created: newlyCreated,
    syncedAt: new Date().toISOString(),
  };
}
