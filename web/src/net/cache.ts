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

    // CacheStorage may be missing, blocked or full; the network then answers alone.
    const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME).catch(() => null);
    let resp = await cache?.match(url).catch(() => undefined);
    if (!resp) {
      resp = await fetch(url, { credentials: 'same-origin' });
      if (!resp.ok) throw new Error(`asset HTTP ${resp.status}: ${url}`);
      await cache?.put(url, resp.clone()).catch(() => undefined);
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
