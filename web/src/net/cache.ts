const CACHE_NAME = 'strawberry-assets-v1';
/** Files kept on the device, some 30 kB each on average. Beyond the first number the oldest go, down to the second. */
const KEEP_MOST = 4000;
const KEEP_AFTER = 3000;

let opened: Promise<Cache | null> | undefined;

/** The device's store, tidied once a visit. It may be missing, blocked or full; the network then answers alone. */
function store(): Promise<Cache | null> {
  opened ??= typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(CACHE_NAME).then((c) => (void tidy(c).catch(() => undefined), c), () => null);
  return opened;
}

/** Entries come in the order they were put in, so the files of older versions go first. */
export async function tidy(cache: Pick<Cache, 'keys' | 'delete'>, most = KEEP_MOST, after = KEEP_AFTER): Promise<void> {
  const keys = await cache.keys();
  if (keys.length > most) await Promise.all(keys.slice(0, keys.length - after).map((k) => cache.delete(k)));
}

/** Deletes Strawberry's persistent browser asset cache (`Settings > Manage Storage > OPTIMIZE`). */
export async function clearAssetCache(): Promise<void> {
  opened = undefined;
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(CACHE_NAME);
  } catch {
    // CacheStorage unavailable or restricted (e.g. private browsing).
  }
}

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

    const cache = await store();
    let resp = await cache?.match(url).catch(() => undefined);
    let noStore = false;
    if (!resp) {
      resp = await fetch(url, { credentials: 'same-origin' });
      if (!resp.ok) throw new Error(`asset HTTP ${resp.status}: ${url}`);
      noStore = /\bno-store\b/i.test(resp.headers?.get('cache-control') ?? '');
      if (!noStore) {
        await cache?.put(url, resp.clone()).catch(() => undefined);
      }
    }
    const buf = await resp.arrayBuffer();
    if (!noStore) {
      this.remember(url, buf);
    }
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
