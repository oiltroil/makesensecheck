interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

export class LruCache<V> {
  protected readonly maxEntries: number;
  protected readonly ttlMs: number;
  protected readonly store = new Map<string, CacheEntry<V>>();

  constructor(maxEntries = 400, ttlMs = 30 * 60 * 1000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
    if (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

/**
 * Hybrid MV3 Service Worker LRU Cache:
 * Keeps fast synchronous Map in RAM and mirrors bounded entries into chrome.storage.session,
 * surviving the ~30s MV3 Service Worker idle termination without burning free API quotas.
 */
export class SessionLruCache<V> extends LruCache<V> {
  private readonly storageKey: string;
  private readonly maxPersisted: number;
  private hydrated = false;
  private revision = 0;
  private hydratePromise: Promise<void> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    storageKey: string,
    maxEntries = 400,
    ttlMs = 45 * 60 * 1000,
    maxPersisted = 300
  ) {
    super(maxEntries, ttlMs);
    this.storageKey = storageKey;
    this.maxPersisted = Math.min(maxEntries, maxPersisted);
  }

  async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    if (this.hydratePromise) return this.hydratePromise;

    this.hydratePromise = (async () => {
      try {
        if (typeof chrome === 'undefined' || !chrome.storage?.session) {
          this.hydrated = true;
          return;
        }
        const revision = this.revision;
        const data = await chrome.storage.session.get(this.storageKey);
        if (revision !== this.revision) return;
        const raw = data[this.storageKey];
        if (Array.isArray(raw)) {
          const now = Date.now();
          for (const item of raw) {
            if (
              Array.isArray(item) &&
              typeof item[0] === 'string' &&
              item[1] &&
              typeof item[1].expiresAt === 'number' &&
              item[1].expiresAt > now
            ) {
              if (!this.store.has(item[0])) {
                this.store.set(item[0], item[1] as CacheEntry<V>);
              }
            }
          }
          // Trim to maxEntries
          while (this.store.size > this.maxEntries) {
            const oldestKey = this.store.keys().next().value;
            if (oldestKey === undefined) break;
            this.store.delete(oldestKey);
          }
        }
      } catch {
        // Fallback silently to RAM-only if session storage is unavailable
      } finally {
        this.hydrated = true;
      }
    })();

    return this.hydratePromise;
  }

  override set(key: string, value: V): void {
    super.set(key, value);
    this.scheduleFlush();
  }

  override clear(): void {
    this.revision++;
    this.hydrated = true;
    super.clear();
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.session) {
        chrome.storage.session.remove(this.storageKey).catch(() => {});
      }
    } catch {
      // Ignore
    }
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushNow();
    }, 350);
  }

  private flushNow(): void {
    try {
      if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
      const now = Date.now();
      const entries: Array<[string, CacheEntry<V>]> = [];
      for (const [k, v] of this.store.entries()) {
        if (v.expiresAt > now) {
          entries.push([k, v]);
        }
      }
      // Keep only the most recent `maxPersisted` entries
      const slice =
        entries.length > this.maxPersisted
          ? entries.slice(entries.length - this.maxPersisted)
          : entries;
      chrome.storage.session.set({ [this.storageKey]: slice }).catch(() => {});
    } catch {
      // Quota or serialization fallback: stay operational in RAM
    }
  }
}

/**
 * Fast deterministic FNV-1a 32-bit string hash for sentence cache keys.
 */
export function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
