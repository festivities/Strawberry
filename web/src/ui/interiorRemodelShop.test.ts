import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShopRow } from '../net/gameApi';
import { clearShopCaches, clearTileShopCaches, syncShopSession } from '../net/shopCache';
import {
  INTERIOR_GROUPS,
  ROOM_TABS,
  formatSaleDeadline,
  interiorPreviewSprite,
  interiorRotationSteps,
  searchAllInteriorTabs,
} from './screens/interiorShop';
import {
  REMODEL_FLOORS,
  createRemodelShop,
  remodelApplySeq,
  remodelArtUrl,
  remodelButtonState,
  remodelInitialFloor,
  remodelVisibleFloors,
} from './screens/remodelShop';
import type { GameContext, ScreenHost } from './screens/host';

const row = (itemCode: string, overrides: Partial<ShopRow> = {}): ShopRow => ({
  itemCode,
  name: '',
  price: 200,
  discountedPrice: 200,
  paymentType: 'GEM',
  sellingIconType: '',
  soldout: false,
  selling: true,
  ...overrides,
});

beforeEach(() => {
  syncShopSession('492963');
  clearShopCaches();
  clearTileShopCaches();
});

afterEach(() => {
  vi.unstubAllGlobals();
  syncShopSession('');
  clearShopCaches();
  clearTileShopCaches();
});

describe('1:1 Interior Shop categories & search (Report 516070878749130753)', () => {
  it('includes all 18 native categories in exact NaInteriorShopLayer order including UPROD (Appliances) and UPROP (Accessories)', () => {
    const codes = ROOM_TABS.map(([c]) => c);
    expect(codes).toEqual([
      'URCMD',
      'UTABL',
      'UCHAIR',
      'UBAD',
      'UDRES',
      'UKICH',
      'UBATH',
      'UMEDIA',
      'UPROD',
      'UPROP',
      'UPLANT',
      'UFOOD',
      'UWLPP',
      'UFLOR',
      'UWNDW',
      'UDOOR',
      'UWLDC',
      'UFLDC',
    ]);
    const elec = INTERIOR_GROUPS.find((g) => g.id === 'electronics');
    const decor = INTERIOR_GROUPS.find((g) => g.id === 'decor');
    expect(elec?.subtabs).toEqual([
      ['UMEDIA', 'Multimedia'],
      ['UPROD', 'Appliances'],
    ]);
    expect(decor?.subtabs).toEqual([
      ['UPROP', 'Accessories'],
      ['UPLANT', 'Plants'],
      ['UFOOD', 'Food'],
    ]);
    expect(INTERIOR_GROUPS.map((g) => g.icon)).toEqual([
      'interior_deco_best',
      'interior_deco_category_02',
      'interior_deco_category_03',
      'interior_deco_category_04',
      'interior_deco_category_05',
      'interior_deco_category_06',
      'interiorshop_deco_recently_item',
    ]);
  });

  it('finds Appliances (UPROD / RUGO*) and Accessories (UPROP / RUPR*) by exact code and by name across all 18 tabs without duplicates', async () => {
    const requestedTabs: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/item-names') {
        return new Response(
          JSON.stringify({
            RUGO007DR: 'Retro Jukebox',
            RUPR00012: 'Crystal Snowglobe',
            RUCH0011X: 'Starter Chair',
          }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const load = async (tab: string): Promise<ShopRow[]> => {
      requestedTabs.push(tab);
      if (tab === 'URCMD') return [row('RUCH0011X')];
      if (tab === 'UCHAIR') return [row('RUCH0011X')];
      if (tab === 'UPROD') return [row('RUGO007DR')];
      if (tab === 'UPROP') return [row('RUPR00012')];
      return [];
    };

    const byApplianceCode = await searchAllInteriorTabs('RUGO007DR', '492963', load);
    expect(requestedTabs).toContain('UPROD');
    expect(requestedTabs).toContain('UPROP');
    expect(requestedTabs).toHaveLength(18);
    expect(byApplianceCode.map((r) => r.itemCode)).toEqual(['RUGO007DR']);
    expect(byApplianceCode[0].name).toBe('Retro Jukebox');

    const byAccessoryName = await searchAllInteriorTabs('snowglobe', '492963', load);
    expect(byAccessoryName.map((r) => r.itemCode)).toEqual(['RUPR00012']);

    // Deduplicates showcase items that appear in both URCMD and their own category tab.
    const dedup = await searchAllInteriorTabs('RUCH0011X', '492963', load);
    expect(dedup.map((r) => r.itemCode)).toEqual(['RUCH0011X']);
  });

  it('formats numeric sellingEnd timestamps into readable deadlines', () => {
    expect(formatSaleDeadline('')).toBe('');
    expect(formatSaleDeadline('1798923600000')).toMatch(/^Sale ends: \d{2}:\d{2} (am|pm), [A-Z][a-z]{2} \d{1,2}$/);
    expect(formatSaleDeadline('Jan 15')).toBe('Sale ends: Jan 15');
  });

  it('resolves directional sprites & mirror fallback for furniture preview rotation', () => {
    const wall = interiorPreviewSprite('RUWA000HR', 0, '', null);
    expect(wall.url).toContain('/wall_l_1.png');
    expect(wall.mirror).toBe(true);
    expect(interiorRotationSteps('RUTI000EW', null)).toEqual([3]);
    expect(
      interiorRotationSteps('RUCH0011X', {
        category: 4,
        sizeX: 1,
        sizeY: 1,
        dirMask: 0b00_00_00_01,
        offsets: [0, 0, 0, 0, 0, 0, 0, 0],
        anis: [],
        plays: [],
        playsAlone: false,
        replaced: false,
        hides: false,
        use: 5,
        seat: null,
        icon: null,
        height: 40,
        tall: 1,
        top: 0,
        small: false,
        turns: 4,
        wallStrips: 1,
      }),
    ).toEqual([3, 0, 1, 2]);
  });
});

describe('1:1 Remodeling Shop logic & apply flow (Report 832608644465950720)', () => {
  it('computes visible floor tabs and opens on the player current room floor (NaRemodelingShopLayer::LoadCurrentLevelShop)', () => {
    expect(REMODEL_FLOORS.map((f) => f.code)).toEqual(['URMEXT', 'URM2F', 'URM3F']);
    expect(remodelVisibleFloors('LEVEL_1').map((f) => f.label)).toEqual(['1F', '2F']);
    expect(remodelVisibleFloors('LEVEL_2').map((f) => f.label)).toEqual(['1F', '2F', '3F']);
    expect(remodelVisibleFloors('LEVEL_3').map((f) => f.label)).toEqual(['1F', '2F', '3F']);

    expect(remodelInitialFloor(1, 'LEVEL_2').code).toBe('URMEXT');
    expect(remodelInitialFloor(2, 'LEVEL_2').code).toBe('URM2F');
    expect(remodelInitialFloor(3, 'LEVEL_3').code).toBe('URM3F');
    // Clamps out-of-range floors safely to the highest visible tab.
    expect(remodelInitialFloor(3, 'LEVEL_1').code).toBe('URM2F');
  });

  it('distinguishes owned-in-use (disabled APPLY), owned-not-in-use (active APPLY), and unowned (active BUY)', () => {
    expect(remodelButtonState(null)).toEqual({ label: 'BUY', disabled: true, action: 'none' });
    expect(remodelButtonState(row('RULA0001G', { existInven: true, inUseYn: true }))).toEqual({
      label: 'APPLY',
      disabled: true,
      action: 'none',
    });
    expect(remodelButtonState(row('RULA0001J', { existInven: true, inUseYn: false, invenSeq: '122300055' }))).toEqual({
      label: 'APPLY',
      disabled: false,
      action: 'apply',
    });
    expect(remodelButtonState(row('RULA0001H', { existInven: false, inUseYn: false }))).toEqual({
      label: 'BUY',
      disabled: false,
      action: 'buy',
    });
  });

  it('resolves invenSeq for apply and keeps synthetic 2F/3F remodel art same-origin', () => {
    expect(remodelApplySeq(row('RULA0001J', { invenSeq: '122300055' }))).toBe('122300055');
    expect(remodelApplySeq(row('RULA0001J'))).toBe('122300055');
    expect(remodelArtUrl('RULA024JL', 'dp.png')).toBe('/arts_item_interior_122399201/dp.png');
    expect(remodelArtUrl('RULA024JL', 'fl_l0_a00.png')).toBe('/arts_item_interior_122399201/fl_l0_a00.png');
  });

  it('switches an already-purchased room size via GET apply endpoint (never purchase/buy) and opens Room Deco on YES', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      cb();
      return 1;
    });
    // Minimal DOM stub to drive createRemodelShop() end-to-end.
    class Node {
      className = '';
      textContent = '';
      disabled = false;
      dataset: Record<string, string> = {};
      listeners = new Map<string, Array<(e?: unknown) => void>>();
      children: Node[] = [];
      private _html = '';
      get innerHTML() {
        return this._html;
      }
      set innerHTML(v: string) {
        this._html = v;
        this.children = [];
        if (v.includes('lp-rm-stage')) {
          for (const cls of ['lp-rm-preview', 'lp-rm-caption', 'lp-rm-tabs', 'lp-rm-strip-wrap', 'lp-rm-strip', 'lp-rm-action']) {
            const n = new Node();
            n.className = cls;
            this.children.push(n);
          }
          return;
        }
        for (const m of v.matchAll(/data-tab="([^"]*)"[^>]*data-active="([^"]*)"/g)) {
          const n = new Node();
          n.className = 'lp-rm-tab';
          n.dataset.tab = m[1];
          n.dataset.active = m[2];
          this.children.push(n);
        }
        for (const m of v.matchAll(/data-item="([^"]*)"[^>]*data-active="([^"]*)"/g)) {
          const n = new Node();
          n.className = 'lp-rm-cell';
          n.dataset.item = m[1];
          n.dataset.active = m[2];
          this.children.push(n);
        }
      }
      querySelector(sel: string): Node | null {
        return this.querySelectorAll(sel)[0] ?? null;
      }
      querySelectorAll(sel: string): Node[] {
        const out: Node[] = [];
        const match = (n: Node) => {
          if (sel.startsWith('.')) return n.className.split(/\s+/).includes(sel.slice(1));
          if (sel === '[data-tab]') return typeof n.dataset.tab === 'string';
          if (sel === '[data-active="true"]') return n.dataset.active === 'true';
          return false;
        };
        const walk = (node: Node) => {
          for (const c of node.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      }
      addEventListener(type: string, fn: (e?: unknown) => void) {
        const arr = this.listeners.get(type) ?? [];
        arr.push(fn);
        this.listeners.set(type, arr);
      }
      click() {
        for (const fn of this.listeners.get('click') ?? []) fn();
      }
    }

    const appliedSeqs: string[] = [];
    const boughtRows: ShopRow[][] = [];
    const prompts: string[] = [];
    const reloadedFloors: Array<number | undefined> = [];
    const editFloors: Array<number | undefined> = [];
    let activeCode = 'RULA0001G'; // 36x36 currently in use; player also owns 18x18 (RULA0001J)

    const screen = createRemodelShop({
      loadStatus: async () => ({ ownMaxGroundLevel: 'LEVEL_2' }),
      loadItems: async (kind) => {
        if (kind !== 'URMEXT') return [];
        return [
          row('RULA0001I', { name: '1F Room (12x12)', price: 0, existInven: true, inUseYn: activeCode === 'RULA0001I', invenSeq: '122300054' }),
          row('RULA0001J', { name: '1F Room (18x18)', price: 2000, existInven: true, inUseYn: activeCode === 'RULA0001J', invenSeq: '122300055' }),
          row('RULA0001G', { name: '1F Room (36x36)', price: 8000, existInven: true, inUseYn: activeCode === 'RULA0001G', invenSeq: '122300052' }),
        ];
      },
      apply: async (seq) => {
        appliedSeqs.push(seq);
        if (seq === '122300055') activeCode = 'RULA0001J';
        return true;
      },
      buy: async (rows) => {
        boughtRows.push(rows);
      },
      confirm: async (text) => {
        prompts.push(text);
        return true;
      },
      notify: async () => undefined,
    });

    const body = new Node();
    let closed = 0;
    const host = {
      close: () => {
        closed++;
      },
      game: {
        aid: () => '10',
        roomFloor: () => 1,
        inRoomParty: () => false,
        reloadOwnRoom: (f?: number) => reloadedFloors.push(f),
        openRoomEdit: (f?: number) => editFloors.push(f),
        refreshBalances: () => undefined,
      } as unknown as GameContext,
    } as unknown as ScreenHost;

    await screen.draw(body as unknown as HTMLElement, host);

    // Initially selects the currently in-use 36x36 room -> button is disabled APPLY.
    const actionBtn = body.querySelector('.lp-rm-action')!;
    expect(actionBtn.textContent).toBe('APPLY');
    expect(actionBtn.disabled).toBe(true);

    // Tap the owned 18x18 cell -> button becomes enabled APPLY.
    const strip = body.querySelector('.lp-rm-strip')!;
    const size18Cell = strip.querySelectorAll('.lp-rm-cell').find((c) => c.dataset.item === 'RULA0001J')!;
    size18Cell.click();
    expect(actionBtn.textContent).toBe('APPLY');
    expect(actionBtn.disabled).toBe(false);
    expect(actionBtn.dataset.action).toBe('apply');

    // Click APPLY -> calls applyRemodel('122300055'), NEVER buy, reloads room, asks 2231, opens Room Deco on 1F.
    actionBtn.click();
    for (let i = 0; i < 12; i++) await Promise.resolve();

    expect(appliedSeqs).toEqual(['122300055']);
    expect(boughtRows).toEqual([]);
    expect(prompts).toEqual([
      'Apply changes to your room now?\nAfter changing this, rearrange your interior items to fit your new room size.',
      'Your room has been resized!\nGo to the Room Deco screen now?',
    ]);
    expect(reloadedFloors).toEqual([1]);
    expect(closed).toBe(1);
    expect(editFloors).toEqual([1]);
  });
});
