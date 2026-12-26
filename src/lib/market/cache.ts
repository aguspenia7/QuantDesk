interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const globalCacheStore = globalThis as unknown as {
  __terminalTtlCaches?: Map<string, Map<string, CacheEntry<unknown>>>;
};

function getNamespaceMap(namespace: string): Map<string, CacheEntry<unknown>> {
  if (!globalCacheStore.__terminalTtlCaches) {
    globalCacheStore.__terminalTtlCaches = new Map();
  }
  let map = globalCacheStore.__terminalTtlCaches.get(namespace);
  if (!map) {
    map = new Map();
    globalCacheStore.__terminalTtlCaches.set(namespace, map);
  }
  return map;
}

export class TtlCache<T> {
  private readonly store: Map<string, CacheEntry<unknown>>;

  constructor(
    namespace: string,
    private readonly defaultTtlMs: number,
  ) {
    this.store = getNamespaceMap(namespace);
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      return undefined;
    }
    return entry.value as T;
  }

  /** Returns stale cached value even if expired (useful as network fallback). */
  getStale(key: string): T | undefined {
    const entry = this.store.get(key);
    return entry ? (entry.value as T) : undefined;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }
}
