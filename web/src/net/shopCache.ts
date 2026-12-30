/**
 * In-memory shop tab cache and balance refresh coalescer.
 *
 * Shop tabs (up to 24,000+ rows in Fashion Shop) are kept per game day (06:00 JST,
 * matching Cherry's `AttendDayKey`) with in-flight request deduplication and dropped
 * on failure so they can be retried.
 */

/** 06:00 JST game-day index matching Cherry's `AttendDayKey` (`(unix + 3h) / 86400`). */
export const gameDayKey = (nowMs = Date.now()): number => Math.floor((nowMs / 1000 + 10_800) / 86_400);

/** Normalizes an avatar gender/species value into the shop species key (`A`, `M`, `F`, or `""`). */
export function speciesKey(gender?: string | null): string {
  const g = (gender ?? '').trim().toUpperCase();
  if (!g) return '';
  if (g === 'ANIMAL' || g === 'A') return 'A';
  if (g === 'MALE' || g === 'M') return 'M';
  return 'F';
}

let globalEpoch = 0;
let tileShopEpoch = 0;
let sessionAid = '';
let sessionSpecies = '';
const liveCaches = new Set<WeakRef<TabCache<unknown>>>();

function purgeLive(tileOnly: boolean): void {
  for (const ref of liveCaches) {
    const cache = ref.deref();
    if (!cache) {
      liveCaches.delete(ref);
      continue;
    }
    if (!tileOnly || cache.tileShop) cache.clear();
  }
}

/** Expires every cached shop tab (e.g. on 61003 "shop updated" or sign-out). */
export function clearShopCaches(): void {
  globalEpoch++;
  purgeLive(false);
}

/** Expires tileShop tabs whose rows carry server-side `existInven`, without evicting Fashion Shop tabs. */
export function clearTileShopCaches(): void {
  tileShopEpoch++;
  purgeLive(true);
}

/** Tracks the active account and species, expiring all shop caches when either changes. */
export function syncShopSession(aid: string, gender?: string | null): void {
  const nextAid = aid || '';
  if (nextAid !== sessionAid) {
    sessionAid = nextAid;
    sessionSpecies = gender ? speciesKey(gender) : '';
    clearShopCaches();
    return;
  }
  if (gender) {
    const nextSpecies = speciesKey(gender);
    if (sessionSpecies && nextSpecies && sessionSpecies !== nextSpecies) {
      clearShopCaches();
    }
    if (nextSpecies) sessionSpecies = nextSpecies;
  }
}

export interface TabCacheOptions {
  /** Also clear on `clearTileShopCaches()` (for shops whose rows carry `existInven`). */
  tileShop?: boolean;
  /** Clock function for 06:00 JST expiry; defaults to `Date.now`. */
  now?: () => number;
}

/** Keeps shop tab rows in memory per game day, sharing in-flight loads and dropping failures. */
export class TabCache<T> {
  readonly tileShop: boolean;
  private day = -1;
  private epoch = -1;
  private tileEpoch = -1;
  private scope = '';
  private readonly entries = new Map<string, Promise<readonly T[]>>();
  private readonly now: () => number;

  constructor(opts: TabCacheOptions = {}) {
    this.tileShop = Boolean(opts.tileShop);
    this.now = opts.now ?? Date.now;
    if (typeof WeakRef === 'function') liveCaches.add(new WeakRef(this as TabCache<unknown>));
  }

  get(key: string, load: () => Promise<readonly T[]>, scope = ''): Promise<readonly T[]> {
    const today = gameDayKey(this.now());
    if (
      this.day !== today ||
      this.epoch !== globalEpoch ||
      (this.tileShop && this.tileEpoch !== tileShopEpoch) ||
      this.scope !== scope
    ) {
      this.entries.clear();
      this.day = today;
      this.epoch = globalEpoch;
      this.tileEpoch = tileShopEpoch;
      this.scope = scope;
    }
    const existing = this.entries.get(key);
    if (existing) return existing;

    let raw: Promise<readonly T[]>;
    try {
      raw = load();
    } catch (err) {
      return Promise.reject(err);
    }
    let pending!: Promise<readonly T[]>;
    pending = raw.then(
      (rows) => rows,
      (err) => {
        if (this.entries.get(key) === pending) this.entries.delete(key);
        throw err;
      },
    );
    this.entries.set(key, pending);
    return pending;
  }

  clear(): void {
    this.entries.clear();
  }
}

/**
 * Combines balance refresh calls arriving within `delayMs` into one run, keeping one
 * final refresh when further changes arrive while a refresh is already in flight.
 */
export class RefreshCoalescer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private pending = false;

  constructor(
    private readonly run: () => Promise<void>,
    private readonly delayMs = 1000,
  ) {}

  trigger(): void {
    this.pending = true;
    if (this.inFlight || this.timer !== null) return;
    this.schedule();
  }

  cancel(): void {
    this.pending = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  private async flush(): Promise<void> {
    if (!this.pending || this.inFlight) return;
    this.pending = false;
    this.inFlight = true;
    try {
      await this.run();
    } catch {
      // Keep existing values on transient failure.
    } finally {
      this.inFlight = false;
      if (this.pending && this.timer === null) this.schedule();
    }
  }
}
