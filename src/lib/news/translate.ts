/**
 * Resilient free English -> Spanish headline translator with in-memory cache.
 * Primary: Google Translate public GTX endpoint (per-headline concurrent batches, never splits lines).
 * Fallback: MyMemory free translation API.
 */

const translationCache = new Map<string, string>();
const MAX_CACHE_SIZE = 600;

export function stripSourceSuffix(raw: string): string {
  return raw
    .replace(/\s+[-|—–]\s+[A-Za-z0-9\s.&'()]{2,40}$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function polishSpanishHeadline(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
}

/** Quick heuristic to avoid re-translating headlines that are already in Spanish */
export function looksSpanish(text: string): boolean {
  const lower = text.toLowerCase();
  if (/[áéíóúñ¿¡]/i.test(text)) return true;
  const esMarkers =
    /\b(el|la|los|las|del|para|por|con|sobre|tras|ante|acciones|bolsa|mercado|precio|sube|baja|cae|caen|suben|millones|cripto|banco|tasas|ganancias|renuncia|anuncia|compra|venta|inversores|hoy)\b/g;
  const matches = lower.match(esMarkers);
  return (matches?.length ?? 0) >= 2;
}

async function translateOneViaGoogle(text: string): Promise<string | null> {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(4_500),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as unknown;
    if (!Array.isArray(json) || !Array.isArray(json[0])) return null;
    const built = (json[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
      .join("");
    const polished = polishSpanishHeadline(built);
    return polished.length > 0 ? polished : null;
  } catch {
    return null;
  }
}

async function translateOneViaMyMemory(text: string): Promise<string | null> {
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|es`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(4_500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    const translated = json.responseData?.translatedText;
    if (!translated || /MYMEMORY WARNING/i.test(translated)) return null;
    const polished = polishSpanishHeadline(translated);
    return polished.length > 0 ? polished : null;
  } catch {
    return null;
  }
}

export async function translateSingleHeadlineToSpanish(rawTitle: string): Promise<string> {
  const clean = stripSourceSuffix(rawTitle);
  if (!clean) return rawTitle;
  if (looksSpanish(clean)) return clean;

  const cached = translationCache.get(clean);
  if (cached) return cached;

  const viaGoogle = await translateOneViaGoogle(clean);
  const finalText = viaGoogle ?? (await translateOneViaMyMemory(clean)) ?? clean;

  if (finalText !== clean) {
    if (translationCache.size >= MAX_CACHE_SIZE) {
      const firstKey = translationCache.keys().next().value;
      if (firstKey) translationCache.delete(firstKey);
    }
    translationCache.set(clean, finalText);
  }
  return finalText;
}

export async function translateHeadlinesToSpanish(rawTitles: string[]): Promise<string[]> {
  const results = new Array<string>(rawTitles.length);
  const CONCURRENCY = 6;

  for (let i = 0; i < rawTitles.length; i += CONCURRENCY) {
    const slice = rawTitles.slice(i, i + CONCURRENCY);
    const translated = await Promise.all(
      slice.map((t) => translateSingleHeadlineToSpanish(t)),
    );
    for (let j = 0; j < translated.length; j++) {
      results[i + j] = translated[j];
    }
  }

  return results;
}
