const CACHE_NAME = 'strawberry-assets-v1';

/**
 * Bounded browser asset loader backed by Cache API when available, with automatic
 * graceful fallback to direct network fetch (safe under iOS Safari 7-day eviction
 * or Private Browsing where CacheStorage may throw).
 */
export class AssetCache {
  private readonly memory = new Map<string, ArrayBuffer>();
  private readonly maxMemoryEntries: number;

  constructor(maxMemoryEntries = 128) {
    this.maxMemoryEntries = maxMemoryEntries;
  }

  async fetchBuffer(url: string): Promise<ArrayBuffer> {
    const mem = this.memory.get(url);
    if (mem) {
      // Refresh LRU position
      this.memory.delete(url);
      this.memory.set(url, mem);
      return mem;
    }

    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(url);
        if (hit && hit.ok) {
          const buf = await hit.arrayBuffer();
          this.remember(url, buf);
          return buf;
        }
        const resp = await fetch(url, { credentials: 'same-origin' });
        if (!resp.ok) {
          throw new Error(`asset HTTP ${resp.status}: ${url}`);
        }
        try {
          await cache.put(url, resp.clone());
        } catch {
          // Quota exceeded or opaque cache failure — continue without blocking gameplay.
        }
        const buf = await resp.arrayBuffer();
        this.remember(url, buf);
        return buf;
      } catch {
        // Fall through to plain fetch if Cache API is blocked.
      }
    }

    const resp = await fetch(url, { credentials: 'same-origin' });
    if (!resp.ok) {
      throw new Error(`asset HTTP ${resp.status}: ${url}`);
    }
    const buf = await resp.arrayBuffer();
    this.remember(url, buf);
    return buf;
  }

  private remember(url: string, buf: ArrayBuffer): void {
    if (this.memory.size >= this.maxMemoryEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey !== undefined) {
        this.memory.delete(oldestKey);
      }
    }
    this.memory.set(url, buf);
  }
}
