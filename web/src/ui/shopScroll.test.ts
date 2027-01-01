import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvatarAppearance } from '../avatar/avatarRenderer';
import type { ShopRow } from '../net/gameApi';
import { clearShopCaches, clearTileShopCaches, syncShopSession } from '../net/shopCache';
import { DressupController, type DressupCallbacks } from './dressupView';
import { footprintDigitsHtml, showSavedNextPopup } from './dom';
import { ScreenHost, captureScrolls, restoreScrolls, type GameContext, type Screen } from './screens/host';
import { orderRows, tileShop } from './screens/shop';
import { visitorBalloonCountLayout } from '../world/gardenRenderer';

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

/** Minimal DOM node stub for exercising scroll capture/restore and ScreenHost in Node Vitest. */
class FakeElement {
  tagName: string;
  className = '';
  id = '';
  hidden = false;
  inert = false;
  value = '';
  textContent = '';
  scrollTop = 0;
  scrollLeft = 0;
  scrollWidth = 0;
  clientWidth = 0;
  isConnected = true;
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  listeners = new Map<string, Array<(e: unknown) => void>>();
  dispatchedEvents: string[] = [];
  private _innerHTML = '';

  constructor(tagName = 'DIV') {
    this.tagName = tagName.toUpperCase();
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    // Parse lightweight elements relevant to ScreenHost, keepFocus, tabs, and pagedGrid.
    this.parseInto(html);
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  append(...nodes: FakeElement[]): void {
    for (const n of nodes) {
      n.parentElement = this;
      this.children.push(n);
    }
  }

  remove(): void {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [];
    this._innerHTML = '';
    this.append(...nodes);
  }

  insertAdjacentHTML(pos: string, html: string): void {
    if (pos === 'beforeend') {
      this._innerHTML += html;
      this.parseInto(html);
    } else if (pos === 'afterbegin') {
      const before = this.children;
      this.children = [];
      this.parseInto(html);
      this.children.push(...before);
      this._innerHTML = html + this._innerHTML;
    }
  }

  private parseInto(html: string): void {
    // Recognize the exact structures created by ScreenHost, DressupController, tileShop, tabs, and pagedGrid.
    const bodyMatch = /class="lp-screen-body"/.test(html);
    if (bodyMatch) {
      const body = new FakeElement('DIV');
      body.className = 'lp-screen-body';
      body.parentElement = this;
      this.children.push(body);
      return;
    }
    const studioMatch = /class="sb-studio-scroll[^"]*"[^>]*data-keep="([^"]*)"/.exec(html);
    if (studioMatch) {
      const scroll = new FakeElement('DIV');
      scroll.className = 'sb-studio-scroll';
      scroll.dataset.keep = studioMatch[1];
      scroll.parentElement = this;
      this.children.push(scroll);
      if (html.includes('id="fashion-grid-host"')) {
        const gridHost = new FakeElement('DIV');
        gridHost.id = 'fashion-grid-host';
        gridHost.className = 'lp-fashion-grid';
        scroll.append(gridHost);
      }
      const sortMatch = /data-shop-sort[^>]*data-sort="([^"]*)"/.exec(html);
      if (sortMatch) {
        const sortBtn = new FakeElement('BUTTON');
        sortBtn.className = 'lp-shop-sort';
        sortBtn.dataset.shopSort = '';
        sortBtn.dataset.sort = sortMatch[1];
        sortBtn.textContent = sortMatch[1] === 'desc' ? '↓ Desc' : '↑ Asc';
        this.append(sortBtn);
      }
      if (html.includes('id="sb-shop-search"')) {
        const searchIn = new FakeElement('INPUT');
        searchIn.id = 'sb-shop-search';
        searchIn.className = 'sb-input lp-shop-search';
        this.append(searchIn);
      }
      if (html.includes('id="fashion-descript"')) {
        const desc = new FakeElement('DIV');
        desc.id = 'fashion-descript';
        desc.className = 'lp-closet-descript';
        this.append(desc);
      }
      if (html.includes('id="fashion-btn-reset"')) {
        const resetBtn = new FakeElement('BUTTON');
        resetBtn.id = 'fashion-btn-reset';
        resetBtn.className = 'lp-closet-icon-btn';
        this.append(resetBtn);
      }
      return;
    }
    if (html.includes('lp-shop-tools') && html.includes('sb-subtabs') && html.includes('lp-shop-grid')) {
      const valMatch = /value="([^"]*)"/.exec(html);
      const sortMatch = /data-sort="([^"]*)"/.exec(html);
      const tools = new FakeElement('DIV');
      tools.className = 'lp-shop-tools';
      const input = new FakeElement('INPUT');
      input.className = 'sb-input lp-shop-search';
      input.value = valMatch?.[1] ?? '';
      const sortBtn = new FakeElement('BUTTON');
      sortBtn.className = 'lp-shop-sort';
      sortBtn.dataset.shopSort = '';
      sortBtn.dataset.sort = sortMatch?.[1] ?? 'asc';
      sortBtn.textContent = sortBtn.dataset.sort === 'desc' ? '↓ Desc' : '↑ Asc';
      tools.append(input, sortBtn);
      const bar = new FakeElement('DIV');
      bar.className = 'sb-subtabs';
      const grid = new FakeElement('DIV');
      grid.className = 'lp-shop-grid';
      this.append(tools, bar, grid);
      return;
    }
    const tabRe = /<button class="sb-subtab"[^>]*data-id="([^"]*)"[^>]*>([^<]*)<\/button>/g;
    let m: RegExpExecArray | null;
    let matched = false;
    while ((m = tabRe.exec(html)) !== null) {
      matched = true;
      const b = new FakeElement('BUTTON');
      b.className = 'sb-subtab';
      b.dataset.id = m[1];
      this.append(b);
    }
    if (matched) return;
    const tileRe = /<button class="lp-shop-tile"[^>]*data-item="([^"]*)"/g;
    while ((m = tileRe.exec(html)) !== null) {
      const b = new FakeElement('BUTTON');
      b.className = 'lp-shop-tile';
      b.dataset.item = m[1];
      this.append(b);
    }
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  dispatchEvent(e: { type?: string }): boolean {
    const type = e?.type ?? '';
    this.dispatchedEvents.push(type);
    for (const fn of this.listeners.get(type) ?? []) fn(e);
    return true;
  }

  click(): void {
    this.dispatchEvent({ type: 'click' });
  }

  focus(): void {}
  scrollIntoView(): void {}
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  contains(other: unknown): boolean {
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }

  querySelectorAll(sel: string): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const c of node.children) {
        if (matches(c, sel)) out.push(c);
        visit(c);
      }
    };
    visit(this);
    return out;
  }

  querySelector(sel: string): FakeElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

function matches(el: FakeElement, sel: string): boolean {
  if (sel === '*') return true;
  if (sel === 'button') return el.tagName === 'BUTTON';
  if (sel === '[data-keep]') return typeof el.dataset.keep === 'string';
  if (sel === '[data-shop-sort]') return typeof el.dataset.shopSort === 'string';
  if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  return false;
}

function stubMinimalDom(): void {
  const doc = {
    body: { dataset: {} as Record<string, string> },
    activeElement: null,
    getElementById: () => null,
    createElement: (tag: string) => new FakeElement(tag),
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Event', class {
    constructor(public type: string) {}
  });
}

function makeGameContext(): GameContext {
  return {
    aid: () => '10',
    brandName: () => 'LINE PLAY',
    cdnHost: () => '',
    photo: () => null,
    badges: () => ({ NEWS: 0, CHAT: 0, NFRD: 0, IFRD: 0, GIFT: 0, POSTBOX: 0, CSET: 0, FACE: 0, ROOM: 0, ALERT: 0 }),
    refreshBalances: () => undefined,
    refreshBadges: () => undefined,
    refreshPhoto: () => undefined,
    setQuestBadge: () => undefined,
    refreshQuestBadge: () => undefined,
    garden: async () => new Uint8Array(),
    previewGarden: () => undefined,
    reloadGarden: () => undefined,
    chat: async () => ({ command: 0, status: 0, resultCode: 0, payload: {} }),
    onPush: () => () => undefined,
    sceneMusic: () => undefined,
    go: () => undefined,
    randomGarden: () => undefined,
    visitRoom: () => undefined,
    joinSquare: () => undefined,
    studio: () => undefined,
    friends: () => undefined,
    profile: () => undefined,
    chatWith: () => undefined,
    editProfile: () => undefined,
    logout: () => undefined,
  };
}

beforeEach(() => {
  syncShopSession('');
  clearShopCaches();
  clearTileShopCaches();
});

afterEach(() => {
  vi.unstubAllGlobals();
  syncShopSession('');
  clearShopCaches();
  clearTileShopCaches();
});

describe('Fashion Shop scroll & position preservation on buyCart', () => {
  it('keeps fashionShown, active tab, and scrollTop on purchase without refetching cached tabs', async () => {
    stubMinimalDom();
    let topsFetches = 0;
    let purchased = 0;
    let savedCb = 0;
    const items = Array.from({ length: 160 }, (_, i) =>
      row(`CUTO${String(i + 1).padStart(5, '0')}`, { name: `Top ${i + 1}` }),
    );
    const target = items[120];
    const owned: Array<{ itemCode: string; invenSeq: string; count: number; price: number; grade: string; dyeType: number }> = [];

    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('/v4/shop/fashion/itemlist/FTOPS')) {
        topsFetches++;
        return new Response(JSON.stringify({ result: { items } }));
      }
      if (url === '/v4/purchase/dress/buy') {
        owned.push({ itemCode: target.itemCode, invenSeq: '121', count: 1, price: 150, grade: 'N', dyeType: 0 });
        return new Response(JSON.stringify({ result: { balance: 850, resultCode: 0, buyItems: [target.itemCode] } }));
      }
      if (url === '/v4/inven/closet/items/all') {
        return new Response(JSON.stringify({ result: { inventoryList: owned, basicFaceList: [] } }));
      }
      if (url === '/v4/avatar/save/v2') {
        return new Response(
          JSON.stringify({ result: { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [{ cd: target.itemCode }] } }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const container = new FakeElement('DIV');
    const ctrl = new DressupController({
      ...noopCallbacks,
      onPurchase: () => {
        purchased++;
      },
      onSaved: () => {
        savedCb++;
      },
    });
    ctrl.aid = '10';
    ctrl.avatar = { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [] };
    ctrl.mode = 'fashion';
    (ctrl as unknown as { container: unknown }).container = container;

    await ctrl.loadFashion('TOPS');
    expect(ctrl.fashionRows).toHaveLength(160);
    expect(topsFetches).toBe(1);

    // Simulate scrolling 3 pages deep and trying on item #121.
    ctrl.fashionShown = 144;
    ctrl.render();
    const scrollElBefore = container.querySelector('.sb-studio-scroll')!;
    scrollElBefore.scrollTop = 3420;
    ctrl.cart = [target];

    await ctrl.buyCart(async () => true);

    const scrollElAfter = container.querySelector('.sb-studio-scroll')!;
    expect(scrollElAfter.scrollTop).toBe(3420);
    expect(ctrl.fashionShown).toBe(144);
    expect(ctrl.fashionTab).toBe('TOPS');
    expect(ctrl.fashionRows).toHaveLength(159);
    expect(ctrl.fashionRows.some((r) => r.itemCode === target.itemCode)).toBe(false);
    expect(ctrl.cart).toEqual([]);
    expect(ctrl.notice).toEqual({ kind: 'ok', text: 'Purchase Complete!' });
    expect(topsFetches).toBe(1);
    expect(purchased).toBe(1);
    expect(savedCb).toBe(1);
  });

  it('keeps active search query, scrollTop, and pagination when buying from Fashion Shop search results', async () => {
    stubMinimalDom();
    const tops = Array.from({ length: 80 }, (_, i) =>
      row(`CUTO${String(i + 1).padStart(5, '0')}`, { name: `Ribbon Top ${i + 1}` }),
    );
    const target = tops[60];
    const owned: Array<{ itemCode: string; invenSeq: string; count: number; price: number; grade: string; dyeType: number }> = [];

    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('/v4/shop/fashion/itemlist/FTOPS')) {
        return new Response(JSON.stringify({ result: { items: tops } }));
      }
      if (url.startsWith('/v4/shop/fashion/itemlist/')) {
        return new Response(JSON.stringify({ result: { items: [] } }));
      }
      if (url === '/v4/purchase/dress/buy') {
        owned.push({ itemCode: target.itemCode, invenSeq: '61', count: 1, price: 150, grade: 'N', dyeType: 0 });
        return new Response(JSON.stringify({ result: { balance: 850, resultCode: 0, buyItems: [target.itemCode] } }));
      }
      if (url === '/v4/inven/closet/items/all') {
        return new Response(JSON.stringify({ result: { inventoryList: owned, basicFaceList: [] } }));
      }
      if (url === '/v4/avatar/save/v2') {
        return new Response(
          JSON.stringify({ result: { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [{ cd: target.itemCode }] } }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const container = new FakeElement('DIV');
    const ctrl = new DressupController(noopCallbacks);
    ctrl.aid = '10';
    ctrl.avatar = { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [] };
    ctrl.mode = 'fashion';
    (ctrl as unknown as { container: unknown }).container = container;

    await ctrl.search('ribbon');
    expect(ctrl.shopQuery).toBe('ribbon');
    expect(ctrl.shopRows).toHaveLength(80);

    ctrl.fashionShown = 96;
    ctrl.render();
    container.querySelector('.sb-studio-scroll')!.scrollTop = 1850;
    ctrl.cart = [target];

    await ctrl.buyCart(async () => true);

    expect(ctrl.shopQuery).toBe('ribbon');
    expect(ctrl.fashionShown).toBe(96);
    expect(ctrl.shopRows).toHaveLength(79);
    expect(ctrl.shopRows.some((r) => r.itemCode === target.itemCode)).toBe(false);
    expect(container.querySelector('.sb-studio-scroll')!.scrollTop).toBe(1850);

    // Switching tabs afterwards still resets pagination and starts at top.
    await ctrl.loadFashion('HAIR');
    expect(ctrl.fashionShown).toBe(48);
    expect(ctrl.shopQuery).toBe('');
    expect(container.querySelector('.sb-studio-scroll')!.scrollTop).toBe(0);
  });
});

describe('ScreenHost scroll preservation', () => {
  it('captures and restores non-zero body and inner scroll offsets and dispatches scroll for horizontal strips', () => {
    stubMinimalDom();
    const body = new FakeElement('DIV');
    body.scrollTop = 420;
    const strip = new FakeElement('DIV');
    strip.className = 'lp-skin-row';
    strip.scrollLeft = 260;
    body.append(strip);

    const snap = captureScrolls(body as unknown as HTMLElement);

    const freshBody = new FakeElement('DIV');
    const freshStrip = new FakeElement('DIV');
    freshStrip.className = 'lp-skin-row';
    freshBody.append(freshStrip);

    restoreScrolls(freshBody as unknown as HTMLElement, snap);
    expect(freshBody.scrollTop).toBe(420);
    expect(freshStrip.scrollLeft).toBe(260);
    expect(freshStrip.dispatchedEvents).toContain('scroll');
  });

  it('preserves scroll on host.show() refresh (e.g. after buying in Worn items / Bait Shop / Exchange)', async () => {
    stubMinimalDom();
    const root = new FakeElement('DIV');
    const host = new ScreenHost(root as unknown as HTMLElement, makeGameContext());
    let drawCount = 0;

    const screen: Screen = {
      title: 'Exchange',
      async draw(body) {
        drawCount++;
        await Promise.resolve();
        const grid = new FakeElement('DIV');
        grid.className = 'lp-shop-grid';
        (body as unknown as FakeElement).append(grid);
      },
    };

    host.open(screen);
    await Promise.resolve();
    await Promise.resolve();
    expect(drawCount).toBe(1);

    const body1 = root.querySelector('.lp-screen-body')!;
    body1.scrollTop = 780;
    body1.querySelector('.lp-shop-grid')!.scrollTop = 310;

    // Simulate post-purchase `host.show()` refresh.
    host.show();
    await Promise.resolve();
    await Promise.resolve();
    expect(drawCount).toBe(2);

    const body2 = root.querySelector('.lp-screen-body')!;
    expect(body2.scrollTop).toBe(780);
    expect(body2.querySelector('.lp-shop-grid')!.scrollTop).toBe(310);
  });

  it('preserves parent scroll across open -> replace -> back (e.g. Gacha machine -> Result -> Again -> OK)', async () => {
    stubMinimalDom();
    const root = new FakeElement('DIV');
    const host = new ScreenHost(root as unknown as HTMLElement, makeGameContext());
    let parentHideCount = 0;

    const parent: Screen = {
      title: 'Gacha Machine',
      hide(gone) {
        if (!gone) parentHideCount++;
      },
      async draw() {
        await Promise.resolve();
      },
    };
    const child1: Screen = { title: 'Result 1', draw() {} };
    const child2: Screen = { title: 'Result 2', draw() {} };

    host.open(parent);
    await Promise.resolve();
    await Promise.resolve();
    root.querySelector('.lp-screen-body')!.scrollTop = 1240;

    host.open(child1);
    await Promise.resolve();
    expect(root.querySelector('.lp-screen-body')!.scrollTop).toBe(0);
    expect(parentHideCount).toBe(1);

    // Replace result screen (Gacha "Again") must not re-hide parent or wipe its saved scroll.
    host.replace(child2);
    await Promise.resolve();
    expect(parentHideCount).toBe(1);

    host.back();
    await Promise.resolve();
    await Promise.resolve();
    expect(root.querySelector('.lp-screen-body')!.scrollTop).toBe(1240);
  });
});

describe('tileShop state & scroll preservation across child screens (e.g. Gifts)', () => {
  it('restores tab, pagination count, and scrollTop after returning from a child screen, and resets on close', async () => {
    stubMinimalDom();
    const dressItems = Array.from({ length: 60 }, (_, i) => row(`CUTO${String(i + 1).padStart(5, '0')}`));
    const roomItems = Array.from({ length: 120 }, (_, i) => row(`RUCH${String(i + 1).padStart(5, '0')}`));
    const observer: { cb: ((entries: Array<{ isIntersecting: boolean }>) => void) | null } = { cb: null };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
          observer.cb = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    const shop = tileShop(
      'Gifts',
      [
        ['DRESS', 'Fashion'],
        ['ROOM', 'Interior'],
      ],
      async (tab) => (tab === 'ROOM' ? roomItems : dressItems),
      () => undefined,
    );

    const root = new FakeElement('DIV');
    const host = new ScreenHost(root as unknown as HTMLElement, makeGameContext());
    const flush = async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    };

    host.open(shop);
    await flush();

    // Switch to Interior tab.
    const body1 = root.querySelector('.lp-screen-body')!;
    const roomBtn = body1.querySelectorAll('button').find((b) => b.dataset.id === 'ROOM')!;
    roomBtn.click();
    await flush();

    // Trigger one pagination step (48 -> 96 items) and scroll deep down.
    const grid1 = body1.querySelector('.lp-shop-grid')!;
    expect(grid1.children.filter((c) => c.className === 'lp-shop-tile')).toHaveLength(48);
    observer.cb?.([{ isIntersecting: true }]);
    expect(grid1.children.filter((c) => c.className === 'lp-shop-tile')).toHaveLength(96);
    body1.scrollTop = 2640;

    // Open Gift Send child screen, then go back after sending.
    host.open({ title: 'Send Gift', draw() {} });
    await flush();
    host.back();
    await flush();

    const body2 = root.querySelector('.lp-screen-body')!;
    const activeTab = body2.querySelectorAll('button').find((b) => b.dataset.active === 'true');
    const grid2 = body2.querySelector('.lp-shop-grid')!;
    expect(activeTab?.dataset.id).toBe('ROOM');
    expect(grid2.children.filter((c) => c.className === 'lp-shop-tile')).toHaveLength(96);
    expect(body2.scrollTop).toBe(2640);

    // Closing the shop completely clears the saved state so reopening starts fresh at Fashion & top.
    host.close();
    host.open(shop);
    await flush();

    const body3 = root.querySelector('.lp-screen-body')!;
    const freshTab = body3.querySelectorAll('button').find((b) => b.dataset.active === 'true');
    const grid3 = body3.querySelector('.lp-shop-grid')!;
    expect(freshTab?.dataset.id).toBe('DRESS');
    expect(grid3.children.filter((c) => c.className === 'lp-shop-tile')).toHaveLength(48);
    expect(body3.scrollTop).toBe(0);
  });
});

describe('Shop ascending / descending sort order', () => {
  it('orderRows reverses for desc without mutating source arrays', () => {
    const src = ['a', 'b', 'c'];
    expect(orderRows(src, 'asc')).toEqual(['a', 'b', 'c']);
    expect(orderRows(src, 'desc')).toEqual(['c', 'b', 'a']);
    expect(src).toEqual(['a', 'b', 'c']);
  });

  it('toggles Fashion Shop between Asc and Desc, resets to page 1 at top, and preserves Desc across buyCart', async () => {
    stubMinimalDom();
    const items = Array.from({ length: 80 }, (_, i) =>
      row(`CUTO${String(i + 1).padStart(5, '0')}`, { name: `Top ${i + 1}` }),
    );
    const owned: Array<{ itemCode: string; invenSeq: string; count: number; price: number; grade: string; dyeType: number }> = [];
    const target = items[79]; // newest item, index 0 in desc order

    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('/v4/shop/fashion/itemlist/FTOPS')) {
        return new Response(JSON.stringify({ result: { items } }));
      }
      if (url === '/v4/purchase/dress/buy') {
        owned.push({ itemCode: target.itemCode, invenSeq: '80', count: 1, price: 150, grade: 'N', dyeType: 0 });
        return new Response(JSON.stringify({ result: { balance: 850, resultCode: 0, buyItems: [target.itemCode] } }));
      }
      if (url === '/v4/inven/closet/items/all') {
        return new Response(JSON.stringify({ result: { inventoryList: owned, basicFaceList: [] } }));
      }
      if (url === '/v4/avatar/save/v2') {
        return new Response(
          JSON.stringify({ result: { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [{ cd: target.itemCode }] } }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const container = new FakeElement('DIV');
    const ctrl = new DressupController(noopCallbacks);
    ctrl.aid = '10';
    ctrl.avatar = { avatarId: '10', name: 'Berry', gender: 'FEMALE', skin: '000', items: [] };
    ctrl.mode = 'fashion';
    (ctrl as unknown as { container: unknown }).container = container;

    await ctrl.loadFashion('TOPS');
    expect(ctrl.fashionOrder).toBe('asc');
    expect(ctrl.shopRows[0].itemCode).toBe('CUTO00001');

    // Scroll deep, then click sort button to switch to Descending.
    ctrl.fashionShown = 96;
    ctrl.render();
    container.querySelector('.sb-studio-scroll')!.scrollTop = 1500;
    container.querySelector('[data-shop-sort]')!.click();

    expect(ctrl.fashionOrder).toBe('desc');
    expect(ctrl.fashionShown).toBe(48);
    expect(ctrl.shopRows[0].itemCode).toBe('CUTO00080');
    expect(container.querySelector('.sb-studio-scroll')!.scrollTop).toBe(0);

    // Scroll down in Desc mode and buy an item: order and scroll stay intact.
    container.querySelector('.sb-studio-scroll')!.scrollTop = 900;
    ctrl.cart = [target];
    await ctrl.buyCart(async () => true);

    expect(ctrl.fashionOrder).toBe('desc');
    expect(ctrl.shopRows[0].itemCode).toBe('CUTO00079');
    expect(container.querySelector('.sb-studio-scroll')!.scrollTop).toBe(900);
  });

  it('toggles tileShop between Asc and Desc and preserves sort order across child screens', async () => {
    stubMinimalDom();
    const items = Array.from({ length: 60 }, (_, i) => row(`RUCH${String(i + 1).padStart(5, '0')}`));
    const shop = tileShop('Gifts', [['ROOM', 'Interior']], async () => items, () => undefined);
    const root = new FakeElement('DIV');
    const host = new ScreenHost(root as unknown as HTMLElement, makeGameContext());
    const flush = async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve();
    };

    host.open(shop);
    await flush();

    const body1 = root.querySelector('.lp-screen-body')!;
    const grid1 = body1.querySelector('.lp-shop-grid')!;
    expect(grid1.children[0].dataset.item).toBe('RUCH00001');

    // Switch to descending via the sort button.
    const sortBtn1 = body1.querySelector('[data-shop-sort]')!;
    body1.scrollTop = 600;
    sortBtn1.click();
    await flush();

    expect(sortBtn1.dataset.sort).toBe('desc');
    expect(sortBtn1.textContent).toBe('↓ Desc');
    expect(body1.scrollTop).toBe(0);
    expect(grid1.children[0].dataset.item).toBe('RUCH00060');

    // Scroll down, open child screen, return: Desc order and scrollTop are restored.
    body1.scrollTop = 1120;
    host.open({ title: 'Send Gift', draw() {} });
    await flush();
    host.back();
    await flush();

    const body2 = root.querySelector('.lp-screen-body')!;
    const sortBtn2 = body2.querySelector('[data-shop-sort]')!;
    const grid2 = body2.querySelector('.lp-shop-grid')!;
    expect(sortBtn2.dataset.sort).toBe('desc');
    expect(grid2.children[0].dataset.item).toBe('RUCH00060');
    expect(body2.scrollTop).toBe(1120);

    // Closing resets order back to Asc.
    host.close();
    host.open(shop);
    await flush();
    const body3 = root.querySelector('.lp-screen-body')!;
    expect(body3.querySelector('[data-shop-sort]')!.dataset.sort).toBe('asc');
    expect(body3.querySelector('.lp-shop-grid')!.children[0].dataset.item).toBe('RUCH00001');
  });
});

describe('1:1 Fashion Shop & Closet reset behavior', () => {
  it('supports Remove all hair and clothes, try-on over stripped base, buy+save, and Restore last saved version', async () => {
    stubMinimalDom();
    const savedBodies: Array<Array<{ itemCode: string }>> = [];
    const seenAppearances: AvatarAppearance[] = [];
    const items = [row('CUTO00099', { name: 'New Top' })];
    const owned = [
      { itemCode: 'CUHA00050', invenSeq: '1', count: 1, price: 100, grade: 'N', dyeType: 0 },
      { itemCode: 'CUTO00050', invenSeq: '2', count: 1, price: 100, grade: 'N', dyeType: 0 },
    ];

    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.startsWith('/v4/shop/fashion/itemlist/FTOPS')) {
        return new Response(JSON.stringify({ result: { items } }));
      }
      if (url === '/v4/purchase/dress/buy') {
        owned.push({ itemCode: 'CUTO00099', invenSeq: '3', count: 1, price: 150, grade: 'N', dyeType: 0 });
        return new Response(JSON.stringify({ result: { balance: 850, resultCode: 0, buyItems: ['CUTO00099'] } }));
      }
      if (url === '/v4/inven/closet/items/all') {
        return new Response(JSON.stringify({ result: { inventoryList: owned, basicFaceList: [] } }));
      }
      if (url === '/v4/avatar/save/v2') {
        const body = JSON.parse(String(init?.body ?? '[]')) as Array<{ itemCode: string }>;
        savedBodies.push(body);
        return new Response(
          JSON.stringify({
            result: {
              avatarId: '10',
              name: 'Berry',
              gender: 'FEMALE',
              skin: '000',
              items: [
                ...body.map((x) => ({ cd: x.itemCode })),
                { cd: 'CUHA00004' },
                { cd: 'CUPA000LO' },
                { cd: 'CUSH0009Q' },
              ],
            },
          }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const container = new FakeElement('DIV');
    const ctrl = new DressupController({
      ...noopCallbacks,
      onAppearanceChange: (app) => seenAppearances.push(app),
    });
    ctrl.aid = '10';
    ctrl.avatar = {
      avatarId: '10',
      name: 'Berry',
      gender: 'FEMALE',
      skin: '000',
      items: [{ cd: 'CUHE00001' }, { cd: 'CUEY00001' }, { cd: 'CUHA00050' }, { cd: 'CUTO00050' }],
    };
    ctrl.closetItems = owned;
    ctrl.equippedCodes = ['CUHE00001', 'CUEY00001', 'CUHA00050', 'CUTO00050'];
    ctrl.mode = 'fashion';
    (ctrl as unknown as { container: unknown }).container = container;

    await ctrl.loadFashion('TOPS');
    expect(container.querySelector('#fashion-btn-reset')).not.toBeNull();
    container.querySelector('.sb-studio-scroll')!.scrollTop = 740;
    ctrl.cart = [items[0]];

    // 1) "Remove all hair and clothes" clears cart, strips preview to face + base hair CUHA00004, keeps scroll.
    await ctrl.handleFashionReset(async () => 1);
    expect(ctrl.cart).toEqual([]);
    expect(ctrl.fashionUndressed).toBe(true);
    expect(container.querySelector('.sb-studio-scroll')!.scrollTop).toBe(740);
    expect(seenAppearances.at(-1)?.items.map((i) => i.code)).toEqual(['CUHE00001', 'CUEY00001', 'CUHA00004']);

    // 2) "Restore last saved version" restores full saved outfit and clears fashionUndressed, keeping scroll.
    ctrl.cart = [items[0]];
    await ctrl.handleFashionReset(async () => 0);
    expect(ctrl.cart).toEqual([]);
    expect(ctrl.fashionUndressed).toBe(false);
    expect(container.querySelector('.sb-studio-scroll')!.scrollTop).toBe(740);
    expect(seenAppearances.at(-1)?.items.map((i) => i.code)).toEqual(['CUHE00001', 'CUEY00001', 'CUHA00050', 'CUTO00050']);

    // 3) Remove all hair and clothes, try on CUTO00099, and buy -> saves stripped base + CUTO00099 (no old hair/top, no synthetic base items).
    await ctrl.handleFashionReset(async () => 1);
    ctrl.cart = [items[0]];
    await ctrl.buyCart(async () => true);

    expect(ctrl.fashionUndressed).toBe(false);
    expect(savedBodies).toHaveLength(1);
    expect(savedBodies[0].map((x) => x.itemCode)).toEqual(['CUHE00001', 'CUEY00001', 'CUTO00099']);
    // Synthetic unowned base codes returned by Cherry are stripped from equippedCodes, while preview fills base hair CUHA00004.
    expect(ctrl.equippedCodes).toEqual(['CUHE00001', 'CUEY00001', 'CUTO00099']);
    expect(seenAppearances.at(-1)?.items.map((i) => i.code)).toEqual(['CUHE00001', 'CUEY00001', 'CUTO00099', 'CUHA00004']);
  });

  it('scopes Closet Restore last saved version to the active major tab and renders base hair when undressed', async () => {
    stubMinimalDom();
    const seenAppearances: AvatarAppearance[] = [];
    const container = new FakeElement('DIV');
    const ctrl = new DressupController({
      ...noopCallbacks,
      onAppearanceChange: (app) => seenAppearances.push(app),
    });
    ctrl.aid = '10';
    ctrl.avatar = {
      avatarId: '10',
      name: 'Berry',
      gender: 'MALE',
      skin: '000',
      items: [{ cd: 'CUHE00001' }, { cd: 'CUEY00001' }, { cd: 'CUHA00010' }, { cd: 'CUTO00010' }],
    };
    ctrl.basicFaceCodes = ['CUHE00001', 'CUEY00001'];
    ctrl.equippedCodes = ['CUHE00001', 'CUEY00099', 'CUHA00020', 'CUON00020'];
    ctrl.mode = 'closet';
    ctrl.majorTab = 'closet';
    (ctrl as unknown as { container: unknown }).container = container;

    // Closet tab "Restore last saved version": keeps unsaved Makeup (CUEY00099), restores saved clothes/hair.
    await ctrl.handleClosetReset(async () => 0);
    expect(ctrl.equippedCodes).toEqual(['CUHE00001', 'CUEY00099', 'CUHA00010', 'CUTO00010']);

    // Closet tab "Remove all hair and clothes": keeps face only in equippedCodes, renders Male base hair CUHA00001.
    await ctrl.handleClosetReset(async () => 1);
    expect(ctrl.equippedCodes).toEqual(['CUHE00001', 'CUEY00099']);
    expect(seenAppearances.at(-1)?.items.map((i) => i.code)).toEqual(['CUHE00001', 'CUEY00099', 'CUHA00001']);

    // Makeup tab "Restore last saved version": keeps current undressed clothes, restores saved Makeup (CUEY00001).
    ctrl.majorTab = 'makeup';
    await ctrl.handleClosetReset(async () => 0);
    expect(ctrl.equippedCodes).toEqual(['CUHE00001', 'CUEY00001']);
    expect(seenAppearances.at(-1)?.items.map((i) => i.code)).toEqual(['CUHE00001', 'CUEY00001', 'CUHA00001']);
  });
});

describe('1:1 NaProfileSaveAndDiarySharePopup (Saved! What next?)', () => {
  it('renders profile_avatar_background_popup structure and resolves camera, diary, close, and cancel cleanly', async () => {
    const appended: FakeDialog[] = [];
    class FakeButton {
      constructor(public value: string) {}
    }
    class FakeDialog {
      className = '';
      tabIndex = 0;
      innerHTML = '';
      open = false;
      removed = false;
      focused = false;
      attrs = new Map<string, string>();
      listeners = new Map<string, Array<(e: unknown) => void>>();
      setAttribute(k: string, v: string) {
        this.attrs.set(k, v);
      }
      showModal() {
        this.open = true;
      }
      focus() {
        this.focused = true;
      }
      close() {
        this.open = false;
      }
      remove() {
        this.removed = true;
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      emit(type: string, e: Record<string, unknown> = {}) {
        for (const fn of this.listeners.get(type) ?? []) fn({ preventDefault: () => undefined, ...e });
      }
    }

    vi.stubGlobal('HTMLButtonElement', FakeButton);
    vi.stubGlobal('document', {
      body: {
        append: (node: FakeDialog) => appended.push(node),
      },
      createElement: () => new FakeDialog(),
    });

    // Camera button
    const p1 = showSavedNextPopup();
    const d1 = appended.at(-1)!;
    expect(d1.className).toBe('lp-saved-pop');
    expect(d1.open).toBe(true);
    expect(d1.focused).toBe(true);
    expect(d1.innerHTML).toContain('common_btn_close_new.png');
    expect(d1.innerHTML).toContain('Saved!\nWhat next?');
    expect(d1.innerHTML).toContain('Take profile picture');
    expect(d1.innerHTML).toContain('Share to Diary');
    expect(d1.innerHTML).not.toContain('>Close<');
    d1.emit('submit', { submitter: new FakeButton('camera') });
    await expect(p1).resolves.toBe('camera');
    expect(d1.open).toBe(false);
    expect(d1.removed).toBe(true);

    // Share to Diary button
    const p2 = showSavedNextPopup();
    appended.at(-1)!.emit('submit', { submitter: new FakeButton('diary') });
    await expect(p2).resolves.toBe('diary');

    // Top-right X button
    const p3 = showSavedNextPopup();
    appended.at(-1)!.emit('submit', { submitter: new FakeButton('close') });
    await expect(p3).resolves.toBe('close');

    // Esc / cancel event
    const p4 = showSavedNextPopup();
    appended.at(-1)!.emit('cancel');
    await expect(p4).resolves.toBe('close');
  });
});

describe('1:1 CImageNumber footprint counters (HomeNew & HomeNew_VisiterBalloon_count)', () => {
  it('formats profile footprint bitmap digits with commas and 9,999+ cap', () => {
    expect(footprintDigitsHtml(2)).toBe('<i data-n="f"></i><i data-n="2" style="--n:2"></i>');
    expect(footprintDigitsHtml(1234)).toBe(
      '<i data-n="f"></i><i data-n="1" style="--n:1"></i><i data-n="c"></i><i data-n="2" style="--n:2"></i><i data-n="3" style="--n:3"></i><i data-n="4" style="--n:4"></i>',
    );
    expect(footprintDigitsHtml(12345)).toBe(
      '<i data-n="f"></i><i data-n="9" style="--n:9"></i><i data-n="c"></i><i data-n="9" style="--n:9"></i><i data-n="9" style="--n:9"></i><i data-n="9" style="--n:9"></i><i data-n="p"></i>',
    );
  });

  it('computes exact HomeNew_VisiterBalloon_count layout with overlapPixel=3pt (6px @2x) and +10px pad', () => {
    // homenew_visiterballoon_num.png is 164x32 (16.4px/digit), numplus.png is 16x32
    const one = visitorBalloonCountLayout(1, 16.4, 16);
    expect(one.text).toBe('1');
    expect(one.plus).toBe(false);
    expect(one.step).toBeCloseTo(10.4, 5);
    expect(one.contentWidth).toBeCloseTo(16.4, 5);
    expect(one.bgWidth).toBe(38);

    const two = visitorBalloonCountLayout(25, 16.4, 16);
    expect(two.text).toBe('25');
    expect(two.plus).toBe(false);
    expect(two.contentWidth).toBeCloseTo(26.8, 5);
    expect(two.bgWidth).toBe(38); // 26.8 + 10 = 36.8 -> stays compact 38px circle!

    const capped = visitorBalloonCountLayout(120, 16.4, 16);
    expect(capped.text).toBe('99');
    expect(capped.plus).toBe(true);
    expect(capped.contentWidth).toBeCloseTo(36.8, 5);
    expect(capped.bgWidth).toBeCloseTo(46.8, 5);
  });
});
