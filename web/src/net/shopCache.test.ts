import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buyRows, buySet, roomSets, sendGift, type ShopRow } from './gameApi';
import {
  RefreshCoalescer,
  TabCache,
  clearShopCaches,
  clearTileShopCaches,
  gameDayKey,
  syncShopSession,
} from './shopCache';
import { DressupController, type DressupCallbacks } from '../ui/dressupView';
import { createTileShopLoader } from '../ui/screens/shop';

const row = (itemCode: string, overrides: Partial<ShopRow> = {}): ShopRow => ({
  itemCode,
  name: '',
  price: 150,
  discountedPrice: 150,
  paymentType: 'GEM',
  sellingIconType: '',
  soldout: false,
  selling: true,
  ...overrides,
});

const noopCallbacks: DressupCallbacks = {
  onBack: () => undefined,
  onPurchase: () => undefined,
  onRecycle: () => undefined,
  onOpenGacha: () => undefined,
  onOpenFaceShop: () => undefined,
  onSaved: () => undefined,
  cdnHost: () => '',
  onAppearanceChange: () => undefined,
  onBalanceChange: () => undefined,
  onAvatarCreated: () => undefined,
};

function makeDressup(aid = '10', gender = 'FEMALE'): DressupController {
  const ctrl = new DressupController(noopCallbacks);
  ctrl.aid = aid;
  ctrl.avatar = { avatarId: aid, name: 'Berry', gender, skin: '000', items: [] };
  return ctrl;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  syncShopSession('');
  clearShopCaches();
  clearTileShopCaches();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  syncShopSession('');
  clearShopCaches();
  clearTileShopCaches();
});

describe('Fashion Shop caching (DressupController)', () => {
  it('loads each tab only once across browsing and two searches in a row, without mutating cached rows', async () => {
    const counts = new Map<string, number>();
    const catalog: Record<string, ShopRow[]> = {
      FHAIR: [row('CUHA00001')],
      FTOPS: [row('CUTO00001'), row('CUTO00002')],
      FBTTM: [row('CUPA00001')],
      FDRESS: [row('CUON00001')],
      FSHOE: [row('CUSH00001')],
      FACC: [row('CUAH00001')],
    };
    const names: Record<string, string> = {
      CUHA00001: 'Pink Ribbon Hair',
      CUTO00001: 'Pink Shirt',
      CUTO00002: 'Blue Hoodie',
      CUPA00001: 'Denim Skirt',
      CUON00001: 'Ribbon Dress',
      CUSH00001: 'White Sneakers',
      CUAH00001: 'Pink Bow',
    };

    vi.stubGlobal('fetch', async (url: string) => {
      const m = /^\/v4\/shop\/fashion\/itemlist\/([^?]+)/.exec(url);
      if (m) {
        counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
        return new Response(JSON.stringify({ result: { items: catalog[m[1]] ?? [] } }));
      }
      if (url === '/api/item-names') {
        return new Response(JSON.stringify(names));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const ctrl = makeDressup('10', 'FEMALE');

    // Browse TOPS first, then run two searches in a row, then browse HAIR.
    await ctrl.loadFashion('TOPS');
    expect(ctrl.fashionRows.map((r) => r.itemCode)).toEqual(['CUTO00001', 'CUTO00002']);

    await ctrl.search('pink');
    expect(ctrl.shopRows.map((r) => r.itemCode)).toEqual(['CUHA00001', 'CUTO00001', 'CUAH00001']);
    expect(ctrl.shopRows.map((r) => r.name)).toEqual(['Pink Ribbon Hair', 'Pink Shirt', 'Pink Bow']);

    await ctrl.search('ribbon');
    expect(ctrl.shopRows.map((r) => r.itemCode)).toEqual(['CUHA00001', 'CUON00001']);

    await ctrl.loadFashion('HAIR');
    // Cached browsing row keeps its original empty name instead of leaking search mutations.
    expect(ctrl.fashionRows[0].name).toBe('');

    expect(Object.fromEntries(counts)).toEqual({
      FHAIR: 1,
      FTOPS: 1,
      FBTTM: 1,
      FDRESS: 1,
      FSHOE: 1,
      FACC: 1,
    });
  });

  it('shares an in-flight tab request between browsing and searching', async () => {
    const counts = new Map<string, number>();
    const topsGate = deferred<Response>();

    vi.stubGlobal('fetch', (url: string) => {
      const m = /^\/v4\/shop\/fashion\/itemlist\/([^?]+)/.exec(url);
      if (m) {
        counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
        if (m[1] === 'FTOPS') return topsGate.promise;
        return Promise.resolve(new Response(JSON.stringify({ result: { items: [] } })));
      }
      if (url === '/api/item-names') {
        return Promise.resolve(new Response(JSON.stringify({ CUTO00010: 'Star Top' })));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const ctrl = makeDressup('10', 'FEMALE');
    const browse = ctrl.loadFashion('TOPS');
    const search = ctrl.search('star');

    expect(counts.get('FTOPS')).toBe(1);
    topsGate.resolve(new Response(JSON.stringify({ result: { items: [row('CUTO00010')] } })));
    await Promise.all([browse, search]);

    expect(counts.get('FTOPS')).toBe(1);
    expect(ctrl.shopRows.map((r) => r.itemCode)).toEqual(['CUTO00010']);
  });

  it('drops a failed tab load so it can be retried while keeping tabs that succeeded', async () => {
    const counts = new Map<string, number>();
    let failAcc = true;

    vi.stubGlobal('fetch', async (url: string) => {
      const m = /^\/v4\/shop\/fashion\/itemlist\/([^?]+)/.exec(url);
      if (m) {
        counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
        if (m[1] === 'FACC' && failAcc) return new Response('err', { status: 500 });
        return new Response(JSON.stringify({ result: { items: [row(`CU${m[1].slice(1, 3)}00099`, { name: `${m[1]} item` })] } }));
      }
      return new Response('{}');
    });

    const ctrl = makeDressup('10', 'FEMALE');
    await ctrl.search('FACC');
    expect(ctrl.notice?.kind).toBe('err');
    expect(counts.get('FACC')).toBe(1);

    failAcc = false;
    await ctrl.search('FACC');
    expect(ctrl.notice).toBeNull();
    expect(ctrl.shopRows).toHaveLength(1);
    expect(counts.get('FACC')).toBe(2);
    expect(counts.get('FHAIR')).toBe(1);
    expect(counts.get('FTOPS')).toBe(1);
  });

  it('keeps filtering out owned items on each use so a purchase disappears without refetching fashion tabs', async () => {
    let topsFetches = 0;
    const itemA = row('CUTO00021', { name: 'Red Tee' });
    const itemB = row('CUTO00022', { name: 'Red Jacket' });

    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('/v4/shop/fashion/itemlist/FTOPS')) {
        topsFetches++;
        return new Response(JSON.stringify({ result: { items: [itemA, itemB] } }));
      }
      if (url.startsWith('/v4/shop/fashion/itemlist/')) {
        return new Response(JSON.stringify({ result: { items: [] } }));
      }
      if (url === '/v4/purchase/dress/buy') {
        return new Response(JSON.stringify({ result: { balance: 850, resultCode: 0, buyItems: ['CUTO00021'] } }));
      }
      return new Response('{}');
    });

    const ctrl = makeDressup('10', 'FEMALE');
    await ctrl.loadFashion('TOPS');
    expect(ctrl.fashionRows.map((r) => r.itemCode)).toEqual(['CUTO00021', 'CUTO00022']);

    // Buying updates closetItems; Fashion Shop reuses cached rows and filters the bought item out at once.
    await buyRows('dress', [itemA]);
    ctrl.closetItems = [{ itemCode: 'CUTO00021', invenSeq: '1', count: 1, price: 150, grade: 'N', dyeType: 0 }];

    await ctrl.loadFashion('TOPS');
    expect(ctrl.fashionRows.map((r) => r.itemCode)).toEqual(['CUTO00022']);

    await ctrl.search('red');
    expect(ctrl.shopRows.map((r) => r.itemCode)).toEqual(['CUTO00022']);
    expect(topsFetches).toBe(1);
  });

  it('expires fashion tabs at 06:00 JST, on error 61003, on sign-out, and on account or species change', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 29, 20, 59, 59)); // 05:59:59 JST

    let topsFetches = 0;
    let animalTopsFetches = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('/v4/shop/fashion/itemlist/FTOPS')) {
        topsFetches++;
        return new Response(JSON.stringify({ result: { items: [row('CUTO00031')] } }));
      }
      if (url.startsWith('/v4/shop/fashion/itemlist/ATOPS')) {
        animalTopsFetches++;
        return new Response(JSON.stringify({ result: { items: [row('CATO00031')] } }));
      }
      if (url === '/v4/purchase/dress/buy') {
        return new Response(JSON.stringify({ errorCode: '61003', errorMessage: 'cherry: shop updated' }), { status: 400 });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    syncShopSession('10', 'FEMALE');
    const ctrl = makeDressup('10', 'FEMALE');

    await ctrl.loadFashion('TOPS');
    await ctrl.loadFashion('TOPS');
    expect(topsFetches).toBe(1);

    // 1. Rollover at 06:00 JST (21:00 UTC)
    vi.setSystemTime(Date.UTC(2026, 11, 29, 21, 0, 0));
    expect(gameDayKey(Date.now())).toBe(gameDayKey(Date.UTC(2026, 11, 29, 20, 59, 59)) + 1);
    await ctrl.loadFashion('TOPS');
    expect(topsFetches).toBe(2);

    // 2. Purchase refused with 61003 ("shop updated")
    await expect(buyRows('dress', [row('CUTO00031')])).rejects.toMatchObject({ code: '61003' });
    await ctrl.loadFashion('TOPS');
    expect(topsFetches).toBe(3);

    // 3. Sign-out
    syncShopSession('');
    clearShopCaches();
    ctrl.reset();
    ctrl.aid = '10';
    ctrl.avatar = { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [] };
    syncShopSession('10', 'FEMALE');
    await ctrl.loadFashion('TOPS');
    expect(topsFetches).toBe(4);

    // 4. Account change
    ctrl.aid = '11';
    ctrl.avatar = { avatarId: '11', name: 'Peach', gender: 'FEMALE', skin: '000', items: [] };
    syncShopSession('11', 'FEMALE');
    await ctrl.loadFashion('TOPS');
    expect(topsFetches).toBe(5);

    // 5. Species change (human -> animal -> human)
    ctrl.avatar = { avatarId: '11', name: 'Peach', gender: 'ANIMAL', skin: '000', items: [] };
    syncShopSession('11', 'ANIMAL');
    await ctrl.loadFashion('TOPS');
    expect(animalTopsFetches).toBe(1);

    ctrl.avatar = { avatarId: '11', name: 'Peach', gender: 'FEMALE', skin: '000', items: [] };
    syncShopSession('11', 'FEMALE');
    await ctrl.loadFashion('TOPS');
    expect(topsFetches).toBe(6);
  });
});

describe('tileShop caching', () => {
  const TABS = [
    ['UTABL', 'Table'],
    ['UCHAIR', 'Chair'],
  ] as const;

  it('loads each tab only once across two searches in a row, shares in-flight loads, and drops failures', async () => {
    const counts = new Map<string, number>();
    const tableGate = deferred<ShopRow[]>();
    let failChair = true;

    const loader = createTileShopLoader(TABS, (id) => {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (id === 'UTABL') return tableGate.promise;
      if (failChair) return Promise.reject(new Error('HTTP 502'));
      return Promise.resolve([row('RUCH00001', { name: 'Wood Chair', existInven: false })]);
    });

    // In-flight browse of UTABL shared with concurrent search.
    const browse = loader.tab('UTABL', '10');
    const firstSearch = loader.search('wood', '10');
    expect(counts.get('UTABL')).toBe(1);

    tableGate.resolve([row('RUTA00001', { name: 'Wood Table', existInven: false })]);
    await browse;
    await expect(firstSearch).rejects.toThrow('HTTP 502');
    expect(counts.get('UTABL')).toBe(1);
    expect(counts.get('UCHAIR')).toBe(1);

    // Retry after UCHAIR failure: only UCHAIR reloads; UTABL stays cached.
    failChair = false;
    const found1 = await loader.search('wood', '10');
    expect(found1.map((r) => r.itemCode)).toEqual(['RUTA00001', 'RUCH00001']);
    expect(counts.get('UTABL')).toBe(1);
    expect(counts.get('UCHAIR')).toBe(2);

    // Second search in a row loads neither tab again.
    const found2 = await loader.search('chair', '10');
    expect(found2.map((r) => r.itemCode)).toEqual(['RUCH00001']);
    expect(counts.get('UTABL')).toBe(1);
    expect(counts.get('UCHAIR')).toBe(2);
  });

  it('clears tileShop tabs after a purchase (existInven) and on 06:00 JST, 61003, sign-out, account, or species change', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 29, 20, 59, 59));

    let owned = false;
    let fetches = 0;
    const loader = createTileShopLoader([['UCHAIR', 'Chair']], async () => {
      fetches++;
      return [row('RUCH00001', { name: 'Wood Chair', existInven: owned })];
    });

    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/v4/purchase/interior/buy') {
        owned = true;
        return new Response(JSON.stringify({ result: { balance: 850 } }));
      }
      if (url === '/v4/purchase/set/buy') {
        return new Response(JSON.stringify({ result: { balance: 500 } }));
      }
      if (url === '/v4/gift/send') {
        return new Response(JSON.stringify({ result: { errorCode: '61003' } }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    syncShopSession('10', 'FEMALE');
    expect((await loader.tab('UCHAIR', '10'))[0].existInven).toBe(false);
    expect((await loader.tab('UCHAIR', '10'))[0].existInven).toBe(false);
    expect(fetches).toBe(1);

    // Purchase clears tileShop cache so updated existInven is fetched.
    await buyRows('interior', [row('RUCH00001')]);
    expect((await loader.tab('UCHAIR', '10'))[0].existInven).toBe(true);
    expect(fetches).toBe(2);

    // Set purchase also clears tileShop cache.
    await buySet(row('GUMH00001', { elementItemCodes: ['RUCH00001'] }));
    await loader.tab('UCHAIR', '10');
    expect(fetches).toBe(3);

    // Gift refusal with 200 + result.errorCode 61003 clears shop caches.
    await expect(sendGift('11', row('RUCH00001'), 'hi')).rejects.toBeInstanceOf(ApiError);
    await loader.tab('UCHAIR', '10');
    expect(fetches).toBe(4);

    // 06:00 JST expiry.
    vi.setSystemTime(Date.UTC(2026, 11, 29, 21, 0, 0));
    await loader.tab('UCHAIR', '10');
    expect(fetches).toBe(5);

    // Species change clears tileShop (giftShop / baseItemShop depend on species).
    syncShopSession('10', 'ANIMAL');
    await loader.tab('UCHAIR', '10');
    expect(fetches).toBe(6);

    // Account change clears tileShop.
    await loader.tab('UCHAIR', '11');
    expect(fetches).toBe(7);

    // Sign-out clears tileShop.
    syncShopSession('');
    clearShopCaches();
    await loader.tab('UCHAIR', '11');
    expect(fetches).toBe(8);
  });

  it('keeps roomSets empty on 404 but drops and retries non-404 errors', async () => {
    let status = 500;
    let fetches = 0;
    vi.stubGlobal('fetch', async () => {
      fetches++;
      if (status === 404) {
        return new Response(JSON.stringify({ errorCode: '404', errorMessage: 'cherry: unknown route' }), { status: 404 });
      }
      return new Response('err', { status });
    });

    const cache = new TabCache<ShopRow>({ tileShop: true });
    await expect(cache.get('', roomSets, '10')).rejects.toThrow();
    expect(fetches).toBe(1);

    status = 404;
    expect(await cache.get('', roomSets, '10')).toEqual([]);
    expect(await cache.get('', roomSets, '10')).toEqual([]);
    expect(fetches).toBe(2);
  });
});

describe('RefreshCoalescer (refreshBalances)', () => {
  it('combines calls within a second and keeps one final refresh after changes during flight', async () => {
    vi.useFakeTimers();
    let runs = 0;
    let gate = deferred<void>();
    const coalescer = new RefreshCoalescer(async () => {
      runs++;
      await gate.promise;
    }, 1000);

    // Burst within 1 second combines into a single run.
    coalescer.trigger();
    vi.advanceTimersByTime(250);
    coalescer.trigger();
    vi.advanceTimersByTime(400);
    coalescer.trigger();
    expect(runs).toBe(0);

    vi.advanceTimersByTime(350); // t = 1000ms
    expect(runs).toBe(1);

    // Further changes arrive while run #1 is still in flight.
    coalescer.trigger();
    vi.advanceTimersByTime(200);
    coalescer.trigger();
    expect(runs).toBe(1);

    // Finish run #1 -> schedules one final trailing refresh after the last change.
    gate.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(runs).toBe(1);

    gate = deferred<void>();
    vi.advanceTimersByTime(999);
    expect(runs).toBe(1);
    vi.advanceTimersByTime(1);
    expect(runs).toBe(2);

    gate.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // No further triggers -> stays quiet.
    vi.advanceTimersByTime(5000);
    expect(runs).toBe(2);
  });

  it('cancels pending and post-flight refreshes on sign-out and recovers from errors', async () => {
    vi.useFakeTimers();
    let runs = 0;
    let shouldFail = true;
    const coalescer = new RefreshCoalescer(async () => {
      runs++;
      if (shouldFail) throw new Error('network');
    }, 1000);

    // Cancelled before firing -> zero runs.
    coalescer.trigger();
    vi.advanceTimersByTime(500);
    coalescer.cancel();
    vi.advanceTimersByTime(2000);
    expect(runs).toBe(0);

    // Recovers cleanly if a run throws.
    coalescer.trigger();
    vi.advanceTimersByTime(1000);
    await Promise.resolve();
    await Promise.resolve();
    expect(runs).toBe(1);

    shouldFail = false;
    coalescer.trigger();
    vi.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(runs).toBe(2);
  });
});
