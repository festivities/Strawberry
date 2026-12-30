import { itemAssetBasePath } from '../../avatar/itemcode';
import { resolveAssetUrl } from '../../net/urls';
import {
  ApiError,
  buyRows,
  buySet,
  dyeBaseShopItems,
  gachaCost,
  gachaItems,
  gachaList,
  giftItems,
  interiorItems,
  petBook,
  petGifts,
  petItems,
  playGacha,
  priceOf,
  remodelItems,
  roomSets,
  sendGift,
  setMainPet,
  type GachaReward,
  type GachaRow,
  type PetGift,
  type PetSpecies,
  type ShopRow,
} from '../../net/gameApi';
import { fillVisibleTileNames, itemName, loadItemNames, searchRows } from '../../net/itemNames';
import { TabCache, clearShopCaches, clearTileShopCaches } from '../../net/shopCache';
import { REL_FRIENDS, fetchFriendsSync } from '../../net/socialApi';
import { art, ask, errorText, esc, isPhone, tell } from '../dom';
import { bindVScroll, vscrollChromeHtml } from '../hscroll';
import { petInfo, remainText } from '../petPopups';
import { guard } from './garden';
import { pagedGrid, tabs, type Screen, type ScreenHost } from './host';

const UI = '/ui_assets/UIImage_hd/';

export const coin = (type: string): string =>
  `<img class="lp-coin" src="${UI}${type === 'CASH' ? 'home_380_icon_cash' : 'home_380_icon_gem'}.png" alt="${type === 'CASH' ? 'Cash' : 'Gems'}" />`;

/** Fallback sprite filename if an item folder lacks `dp.png`. */
export function itemArtFallback(code: string): string {
  if (/^R.WA/.test(code)) return 'wall_l_1.png';
  if (/^R.TI/.test(code)) return 'tile_1.png';
  if (/^G.BP/.test(code)) return 'pattern_1.png';
  return /^[RG]/.test(code) ? 'fl_l0_a00.png' : '0_0.png';
}

/** An item's shop picture; an item without one shows its first part. */
export function itemArt(code: string, cdnHost: string): string {
  const base = resolveAssetUrl(itemAssetBasePath(code) ?? '', cdnHost);
  return art(`${base}/dp.png`, '', `${base}/${itemArtFallback(code)}`);
}

/** One shop tile: picture, sale mark, price, item name (`InteriorShopCell.plist` `TX_ITEMNAME`), and an owned tick. */
export function shopTile(row: ShopRow, cdnHost: string, picked = false): string {
  const cost = priceOf(row);
  const was = cost < row.price ? `<s>${row.price}</s> ` : '';
  const code = row.petSkinCode || row.elementItemCodes?.[0] || row.itemCode;
  const label = itemName(row);
  return `
    <button class="lp-shop-tile" type="button" data-item="${esc(row.itemCode)}" ${label ? `data-name="${esc(label)}"` : ''} data-active="${picked}" ${row.soldout ? 'disabled' : ''} aria-label="${esc(label || 'Item')}, ${cost} ${row.paymentType === 'CASH' ? 'Cash' : 'Gems'}">
      <span class="lp-shop-art">${itemArt(code, cdnHost)}
        ${row.sellingIconType === 'SALE' ? '<em>SALE</em>' : row.sellingIconType === 'RARE' ? '<em class="lp-rare">RARE</em>' : ''}
      </span>
      <b class="lp-tile-name">${esc(label)}</b>
      <span class="lp-price">${coin(row.paymentType)}${was}${cost.toLocaleString()}</span>
    </button>`;
}

/** The original's question before a purchase (strings 2001, 2112), with single-item art and name when available. */
export const askBuy = async (rows: ShopRow[], cdnHost = ''): Promise<boolean> => {
  const sum = (cash: boolean) =>
    rows.filter((r) => (r.paymentType === 'CASH') === cash).reduce((n, r) => n + priceOf(r), 0).toLocaleString();
  const parts = [
    rows.some((r) => r.paymentType !== 'CASH') ? `${sum(false)} gems` : '',
    rows.some((r) => r.paymentType === 'CASH') ? `${sum(true)} Cash` : '',
  ];
  let lead = '';
  let pic = '';
  if (rows.length === 1) {
    const r = rows[0];
    if (!itemName(r) && typeof fetch === 'function') {
      await loadItemNames([r.itemCode]).catch(() => undefined);
    }
    const name = itemName(r);
    if (name) lead = `${name}\n`;
    const code = r.petSkinCode || r.elementItemCodes?.[0] || r.itemCode;
    if (code) pic = itemArt(code, cdnHost);
  }
  return ask(`${lead}Would you like to purchase \nthe item(s) for ${parts.filter(Boolean).join(' and ')}?`, 'BUY', 'CANCEL', pic);
};

/** Asks, buys and reports; returns whether the purchase went through. */
async function purchase(host: ScreenHost, rows: ShopRow[], buy: () => Promise<unknown>, done = 'Purchase Complete!'): Promise<boolean> {
  if (!(await askBuy(rows, host.game.cdnHost()))) return false;
  try {
    await buy();
  } catch (err) {
    if (err instanceof ApiError && err.code === '61003') clearShopCaches();
    await tell(errorText(err));
    return false;
  }
  clearTileShopCaches();
  host.game.refreshBalances();
  await tell(done);
  return true;
}

export type ShopOrder = 'asc' | 'desc';

/** Applies ascending (catalog default) or descending (reversed) order without mutating `rows`. */
export function orderRows<T>(rows: readonly T[], order: ShopOrder): T[] {
  return order === 'desc' ? [...rows].reverse() : [...rows];
}

export const searchBox = (value = '', id = ''): string =>
  `<input class="sb-input lp-shop-search" ${id && `id="${id}"`} type="search" enterkeyhint="search" maxlength="60" placeholder="Search" aria-label="Search" value="${esc(value)}" />`;

/** Compact shop toolbar: search box paired with an ascending/descending order toggle. */
export function shopToolsHtml(value = '', order: ShopOrder = 'asc', searchId = ''): string {
  const desc = order === 'desc';
  return `<div class="lp-shop-tools">${searchBox(value, searchId)}<button class="lp-shop-sort" type="button" data-shop-sort data-sort="${order}" aria-label="Sort order: ${desc ? 'Descending' : 'Ascending'}" title="Switch to ${desc ? 'ascending' : 'descending'} order">${desc ? '↓ Desc' : '↑ Asc'}</button></div>`;
}

/** Updates a shop sort button's label and attributes in place after toggling order. */
export function syncSortButton(btn: HTMLButtonElement, order: ShopOrder): void {
  const desc = order === 'desc';
  btn.dataset.sort = order;
  btn.textContent = desc ? '↓ Desc' : '↑ Asc';
  btn.setAttribute('aria-label', `Sort order: ${desc ? 'Descending' : 'Ascending'}`);
  btn.setAttribute('title', `Switch to ${desc ? 'ascending' : 'descending'} order`);
}

/** Calls `run` once typing pauses, on Enter/Search submit (including mobile IME), or on native clear `×`. */
export function onSearch(input: HTMLInputElement, run: (query: string) => void): void {
  let timer = 0;
  let dirty = false;
  let committed: string | null = input.value.trim();
  const commit = () => {
    clearTimeout(timer);
    const val = input.value.trim();
    if (!dirty && val === committed) return;
    dirty = false;
    committed = val;
    run(val);
  };
  input.addEventListener('compositionstart', () => {
    dirty = true;
  });
  input.addEventListener('input', (e) => {
    dirty = true;
    clearTimeout(timer);
    if (!(e as InputEvent).isComposing) timer = window.setTimeout(commit, 300);
  });
  input.addEventListener('compositionend', () => {
    if (input.value.trim() === committed && !dirty) return;
    dirty = true;
    clearTimeout(timer);
    timer = window.setTimeout(commit, 300);
  });
  input.addEventListener('search', () => {
    if (dirty || input.value.trim() !== committed) {
      dirty = true;
      commit();
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (dirty || input.value.trim() !== committed) {
      dirty = true;
      commit();
    }
    if (isPhone()) input.blur();
  });
}

/** The rows that match, with their names filled in without mutating cached rows. */
export async function findRows<T extends { itemCode: string; name?: string }>(rows: readonly T[], query: string): Promise<T[]> {
  await loadItemNames(rows.filter((r) => !r.name).map((r) => r.itemCode));
  return searchRows(rows, query).map((r) => (r.name ? r : { ...r, name: itemName(r) }));
}

/** Cached tab loader and cross-tab search shared by every `tileShop`. */
export function createTileShopLoader(
  tabList: ReadonlyArray<readonly [string, string]>,
  load: (tab: string) => Promise<ShopRow[]>,
): {
  tab: (id: string, aid: string) => Promise<readonly ShopRow[]>;
  search: (query: string, aid: string) => Promise<ShopRow[]>;
} {
  const cache = new TabCache<ShopRow>({ tileShop: true });
  const tab = (id: string, aid: string) => cache.get(id, () => load(id), aid);
  const search = async (query: string, aid: string) =>
    findRows((await Promise.all(tabList.map(([id]) => tab(id, aid)))).flat(), query);
  return { tab, search };
}

/** A shop with tabs of tiles that are bought one at a time; the search looks through every tab. */
export function tileShop(
  title: string,
  tabList: ReadonlyArray<readonly [string, string]>,
  load: (tab: string) => Promise<ShopRow[]>,
  onTap: (row: ShopRow, host: ScreenHost) => void | Promise<void>,
  look = 'lp-theme-navy',
): Screen {
  const loader = createTileShopLoader(tabList, load);
  /** Remembered while another screen (e.g. Gift Send or Minipet Book) temporarily covers this shop. */
  let saved: { tab: string; query: string; order: ShopOrder; shown: number; scrollTop: number } | null = null;
  let currentBody: HTMLElement | null = null;
  let currentTab = '';
  let currentQuery = '';
  let currentOrder: ShopOrder = 'asc';
  let currentShown = 48;

  return {
    title,
    look,
    hide(gone) {
      if (gone) {
        saved = null;
      } else if (currentBody) {
        saved = {
          tab: currentTab,
          query: currentQuery,
          order: currentOrder,
          shown: currentShown,
          scrollTop: currentBody.scrollTop,
        };
      }
      currentBody = null;
    },
    async draw(body, host) {
      const restore = saved;
      saved = null;
      currentBody = body;
      currentQuery = restore?.query ?? '';
      currentOrder = restore?.order ?? 'asc';
      currentShown = restore?.shown ?? 48;
      body.innerHTML = `${shopToolsHtml(currentQuery, currentOrder)}<div class="sb-subtabs"></div><div class="lp-shop-grid"></div>`;
      const [tools, bar, grid] = [...body.children] as [HTMLElement, HTMLElement, HTMLElement];
      const box = tools.querySelector<HTMLInputElement>('.lp-shop-search')!;
      const sortBtn = tools.querySelector<HTMLButtonElement>('[data-shop-sort]');
      const screenEl = body.parentElement;
      let syncVScroll: () => void = () => undefined;
      if (screenEl && screenEl.classList?.contains('lp-screen')) {
        screenEl.querySelector('.lp-screen-vscroll')?.remove();
        screenEl.insertAdjacentHTML('beforeend', vscrollChromeHtml(`Scroll ${title}`).replace('lp-vscroll-bar', 'lp-vscroll-bar lp-screen-vscroll'));
        syncVScroll = bindVScroll(screenEl, body);
      }
      const aid = () => host.game.aid();
      let turn = 0;
      const fill = async (rows: () => Promise<readonly ShopRow[]>, empty?: string, initialCount = 48, restoreTop = 0) => {
        const mine = ++turn;
        grid.innerHTML = '<div class="sb-empty">Loading</div>';
        syncVScroll();
        try {
          const list = orderRows(await rows(), currentOrder);
          if (mine !== turn) return;
          pagedGrid(
            grid,
            list,
            (r) => shopTile(r, host.game.cdnHost()),
            (r) => void onTap(r, host),
            empty,
            (n) => {
              currentShown = n;
              fillVisibleTileNames(grid);
              syncVScroll();
            },
            initialCount,
          );
          if (restoreTop > 0) body.scrollTop = restoreTop;
          syncVScroll();
        } catch (err) {
          if (mine === turn) {
            grid.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
            syncVScroll();
          }
        }
      };
      const loadActive = () => {
        currentShown = 48;
        body.scrollTop = 0;
        if (!currentQuery) return fill(() => loader.tab(currentTab, aid()));
        return fill(() => loader.search(currentQuery, aid()), 'No results found.');
      };
      let initial = restore;
      let firstLoad: Promise<void> = Promise.resolve();
      tabs(
        bar,
        tabList,
        (id) => {
          currentTab = id;
          if (initial) {
            const snap = initial;
            initial = null;
            if (snap.query) {
              bar.hidden = true;
              firstLoad = fill(() => loader.search(snap.query, aid()), 'No results found.', snap.shown, snap.scrollTop);
            } else {
              firstLoad = fill(() => loader.tab(id, aid()), undefined, snap.shown, snap.scrollTop);
            }
            return;
          }
          currentShown = 48;
          firstLoad = fill(() => loader.tab(id, aid()));
        },
        restore?.tab,
      );
      bar.hidden = Boolean(currentQuery) || tabList.length < 2;
      sortBtn?.addEventListener('click', () => {
        currentOrder = currentOrder === 'asc' ? 'desc' : 'asc';
        syncSortButton(sortBtn, currentOrder);
        void loadActive();
      });
      onSearch(box, (query) => {
        currentQuery = query;
        bar.hidden = Boolean(query) || tabList.length < 2;
        void loadActive();
      });
      await firstLoad;
    },
  };
}

const ROOM_TABS = [
  ['URCMD', 'Recommended'],
  ['UWLPP', 'Wallpaper'],
  ['UFLOR', 'Flooring'],
  ['UTABL', 'Table'],
  ['UCHAIR', 'Chair'],
  ['UBAD', 'Bed'],
  ['UDRES', 'Dresser'],
  ['UKICH', 'Kitchen'],
  ['UBATH', 'Bath'],
  ['UMEDIA', 'Electronics'],
  ['UPLANT', 'Plant'],
  ['UFOOD', 'Food'],
  ['UWNDW', 'Window'],
  ['UDOOR', 'Door'],
  ['UWLDC', 'Wall Decor'],
  ['UFLDC', 'Floor Decor'],
] as const;

const buyInterior = async (r: ShopRow, host: ScreenHost): Promise<void> => {
  await purchase(host, [r], () => buyRows('interior', [r]));
};

export const interiorShop = tileShop('Interior', ROOM_TABS, interiorItems, buyInterior);

const petTiles = tileShop(
  'Pets',
  [
    ['UDOGINT', 'Dog'],
    ['UCATINT', 'Cat'],
    ['URIDEINT', 'Ride'],
  ],
  petItems,
  async (r, host) => {
    if (r.existInven) {
      await tell('Item already purchased.');
      return;
    }
    if (await purchase(host, [r], () => buyRows('interior', [r]), 'Purchase complete!\nTry placing a pet item in your room and call over your new furry friend.')) {
      r.existInven = true;
    }
  },
);

export const petShop: Screen = {
  title: petTiles.title,
  look: 'lp-theme-navy',
  hide: (gone, host) => petTiles.hide?.(gone, host),
  draw(body, host) {
    const done = petTiles.draw(body, host);
    body.insertAdjacentHTML('afterbegin', '<button class="lp-bar" type="button" data-book><span>Minipet Book</span></button>');
    body.querySelector('[data-book]')!.addEventListener('click', () => host.open(petBookScreen));
    return done;
  },
};

/** Tabs with the pictures of `Minipet_petbook_category_cell.plist`. */
function petTabs(bar: HTMLElement, list: ReadonlyArray<readonly [string, string, string]>, onPick: (id: string) => void): void {
  tabs(bar, list.map(([id, label]) => [id, label] as const), onPick);
  [...bar.children].forEach((b, i) =>
    b.insertAdjacentHTML('afterbegin', art(`${UI}img_minipet_cate_${list[i][2]}_on.png`, 'lp-on') + art(`${UI}img_minipet_cate_${list[i][2]}_off.png`, 'lp-off')),
  );
}

/** The pet book: every species, and which of them live here. */
export const petBookScreen: Screen = {
  title: 'Minipet Book',
  look: 'lp-theme-petbook',
  draw(body, host) {
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-petbook"></div>';
    const [bar, grid] = [...body.children] as HTMLElement[];
    let current = '';
    const show = async (kind: string, keepScroll = false) => {
      current = kind;
      if (!keepScroll) grid.innerHTML = '<div class="sb-empty">Loading</div>';
      try {
        const rows = await petBook(kind);
        if (current !== kind) return;
        const bodyTop = keepScroll ? body.scrollTop : 0;
        const gridTop = keepScroll ? grid.scrollTop : 0;
        const own = (p: PetSpecies) => p.petId !== '0';
        grid.innerHTML = rows.length
          ? rows
              .map((p, i) => {
                const name = p.petName || p.raceNm;
                return `<figure class="lp-petcard" data-locked="${!own(p) && !p.interiorOwnYn}">
                  ${p.level > 0 ? art(`${UI}img_minipet_book_mypet_badge_s.png`, 'lp-petcard-badge') : ''}
                  ${p.representYn ? art(`${UI}img_minipet_flag_inuse.png`, 'lp-petcard-used') : ''}
                  <span class="lp-shop-art">${itemArt(p.skinCode, host.game.cdnHost())}</span><b>${esc(name)}</b>
                  <span class="lp-petcard-gauge" data-empty="${p.exp <= 0}" style="--v:${p.maxExp > 0 ? Math.min(1, p.exp / p.maxExp) : 0}"><b>${p.exp}</b>/${p.maxExp}</span>
                  ${Number(p.defaultCallRemainTimestamp) > 0 ? `<span class="lp-petcard-timer">${art(`${UI}img_minipet_book_card_timericon.png`)}${remainText(Number(p.defaultCallRemainTimestamp))}</span>` : ''}
                  ${p.defaultCallYn && !p.finalLevelYn ? art(`${UI}img_minipet_book_card_call.png`, 'lp-petcard-call') : ''}
                  <button class="${own(p) ? 'lp-petcard-more' : 'lp-petcard-shop'}" type="button" ${own(p) ? `data-more="${i}">Details` : 'data-shop>SHOP'}</button>
                  ${own(p) && p.level > 0 ? `<button class="lp-petcard-fav" type="button" data-i="${i}" aria-pressed="${p.representYn}" aria-label="Main Pet: ${esc(name)}">${art(`${UI}minipet_btn_fav_${p.representYn ? 'on' : 'off'}.png`)}</button>` : ''}
                </figure>`;
              })
              .join('')
          : `<div class="lp-petcard-none">${art(`${UI}img_minipet_petbook_nomypet.png`)}You don't have any Personal Pets yet.</div>`;
        grid.querySelectorAll('[data-shop]').forEach((el) => el.addEventListener('click', () => host.open(petShop)));
        grid.querySelectorAll<HTMLElement>('[data-more]').forEach((el) =>
          el.addEventListener('click', guard(async () => {
            if (!(await petInfo(rows[Number(el.dataset.more)].petId, { cdn: host.game.cdnHost(), own: true }))) return;
            host.game.refreshBalances();
            await show(kind, true);
          })),
        );
        grid.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
          el.addEventListener('click', guard(async () => {
            const p = rows[Number(el.dataset.i)];
            await setMainPet(p.representYn ? null : p.petId);
            await show(kind, true);
          })),
        );
        if (bodyTop > 0) body.scrollTop = bodyTop;
        if (gridTop > 0) grid.scrollTop = gridTop;
      } catch (err) {
        if (current === kind) grid.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
      }
    };
    petTabs(bar, [['MYPET', 'My Pet', '00'], ['UDOG', 'Dogs', '01'], ['UCAT', 'Cats', '02'], ['UTOY', 'Toys', '03'], ['URIDE', 'Ride', '04']], (id) => void show(id));
    bar.insertAdjacentHTML('beforeend', `<button class="lp-petbook-gifts" type="button" aria-label="Gift Collection">${art(`${UI}btn_minipet_book_gift.png`)}</button>`);
    bar.lastElementChild!.addEventListener('click', () => host.open(petGiftScreen));
  },
};

/** `Minipet_collection.plist`: the present of every kind of pet, and which are here. */
const petGiftScreen: Screen = {
  title: 'Gift Collection',
  look: 'lp-theme-petbook lp-theme-petgifts',
  draw(body, host) {
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-petgifts lp-grow"></div><p class="sb-hint">Select the item for a closer look.</p>';
    const [bar, grid] = [...body.children] as HTMLElement[];
    const cdn = host.game.cdnHost();
    let current = '';
    const show = async (kind: string) => {
      current = kind;
      grid.innerHTML = '';
      let rows: PetGift[];
      try {
        rows = await petGifts(kind);
      } catch (err) {
        if (current === kind) grid.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
        return;
      }
      if (current !== kind) return;
      grid.innerHTML =
        rows
          .map((g, i) =>
            g.gatherYn && g.giftItemCode
              ? `<button type="button" data-i="${i}" aria-label="${esc(g.itemName)}">${itemArt(g.giftItemCode, cdn)}${g.itemGradeCode === 'RARE' ? art(`${UI}img_minipet_giftcollection_list_rare.png`, 'lp-petgift-rare') : ''}</button>`
              : '<span></span>',
          )
          .join('') || '<div class="sb-empty">Empty</div>';
      grid.querySelectorAll<HTMLElement>('[data-i]').forEach((el) =>
        el.addEventListener('click', () => {
          const g = rows[Number(el.dataset.i)];
          void tell(`${g.itemName}\nPresent from your pet ${g.petName}`, itemArt(g.giftItemCode, cdn));
        }),
      );
    };
    petTabs(bar, [['UDOG', 'Dogs', '01'], ['UCAT', 'Cats', '02'], ['UTOY', 'Toys', '03'], ['URIDE', 'Ride', '04']], (id) => void show(id));
  },
};

export const setShop = tileShop('Sets', [['', 'All']], roomSets, async (r, host) => {
  await purchase(host, [r], () => buySet(r));
});

export const baseItemShop = tileShop('Colorant Base Items', [['', 'All']], dyeBaseShopItems, async (r, host) => {
  await purchase(host, [r], () => buyRows('dress', [r]));
});

export const remodelShop: Screen = {
  title: 'Remodel',
  look: 'lp-theme-navy',
  async draw(body, host) {
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-list"></div>';
    const [bar, list] = [...body.children] as HTMLElement[];
    const show = async (kind: string, keepScroll = false) => {
      let rows: ShopRow[] = [];
      try {
        rows = await remodelItems(kind);
      } catch (err) {
        list.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
        return;
      }
      const top = keepScroll ? body.scrollTop : 0;
      list.innerHTML = rows
        .map(
          (r, i) => `
          <div class="lp-row">
            <strong>${esc(r.name)}</strong>
            ${
              r.inUseYn
                ? '<span class="sb-hint">In Use</span>'
                : `<button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-i="${i}">${r.existInven || priceOf(r) === 0 ? 'APPLY' : `${coin(r.paymentType)}${priceOf(r).toLocaleString()}`}</button>`
            }
          </div>`,
        )
        .join('');
      if (top > 0) body.scrollTop = top;
      list.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', async () => {
          const r = rows[Number(b.dataset.i)];
          if (await purchase(host, [r], () => buyRows('interior', [r]))) void show(kind, true);
        }),
      );
    };
    tabs(
      bar,
      [
        ['URMEXT', '1F'],
        ['URM2F', '2F'],
        ['URM3F', '3F'],
      ],
      (id) => void show(id),
    );
  },
};

export const giftShop = tileShop(
  'Gifts',
  [
    ['DRESS', 'Fashion'],
    ['ROOM', 'Interior'],
  ],
  (tab) => giftItems(tab as 'DRESS' | 'ROOM'),
  (r, host) => host.open(giftSend(r)),
  'lp-theme-postbox',
);

/** GiftShop send popup: To, message, total. */
function giftSend(row: ShopRow): Screen {
  return {
    title: 'Gifts',
    look: 'lp-theme-postbox',
    async draw(body, host) {
      const sync = await fetchFriendsSync();
      const friends = sync.buddyList.filter((f) => f.friendStatus === REL_FRIENDS && !f.bot);
      if (friends.length === 0) {
        body.innerHTML = '<div class="sb-empty">You have no friends.</div>';
        return;
      }
      body.innerHTML = `
        <form class="lp-form">
          <div class="lp-form-item">${shopTile(row, host.game.cdnHost())}</div>
          <label class="sb-field">To
            <select class="sb-select" name="to">${friends.map((f) => `<option value="${esc(f.avatarNo)}">${esc(f.avatarName)}</option>`).join('')}</select>
          </label>
          <label class="sb-field">Message
            <input class="sb-input" name="msg" maxlength="60" placeholder="Write a message" />
          </label>
          <button class="lp-btn lp-btn-coral" type="submit">Send Gift</button>
        </form>`;
      body.querySelector('form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = new FormData(e.target as HTMLFormElement);
        if (await purchase(host, [row], () => sendGift(String(data.get('to')), row, String(data.get('msg') ?? '')), 'Gift sent.')) host.back();
      });
    },
  };
}

const banner = (g: GachaRow, host: ScreenHost): string =>
  g.gachaMainBannerImageUrl
    ? art(resolveAssetUrl(`/${g.gachaMainBannerImageUrl.replace(/^\//, '')}`, host.game.cdnHost()), '', `${UI}gacha_main_topbanner_default.png`)
    : art(`${UI}gacha_main_topbanner_default.png`);

/** `GachaShopMain`: the first machine large (`_cell1_topbanner`), the others as rows (`_cell4_list`). */
export const gachaShop: Screen = {
  title: 'Gacha',
  bare: true,
  async draw(body, host) {
    const list = await gachaList();
    const [top, ...rest] = list;
    body.innerHTML = `
      <div class="lp-gm">
        <button class="lp-gm-x" type="button" aria-label="Close">${art(`${UI}home_380_icon_close.png`)}</button>
        ${
          top
            ? `<button class="lp-gm-top" type="button" data-i="0"><span>${banner(top, host)}</span><h2>${esc(top.gachaName)}</h2><p>${esc(top.gachaDesc)}</p></button>
               ${rest
                 .map((g, i) => `<button class="lp-gm-row" type="button" data-i="${i + 1}"><span>${banner(g, host)}</span><b>${esc(g.gachaName)}</b><i>${coin('GEM')}${gachaCost(g, false).price.toLocaleString()}</i></button>`)
                 .join('')}`
            : '<div class="sb-empty">Empty</div>'
        }
      </div>`;
    body.querySelector('.lp-gm-x')!.addEventListener('click', () => host.back());
    body.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => host.open(gachaMachine(list[Number(b.dataset.i)]))));
  },
};

/** `GachaShopNew_collection`: the machine, its two buttons and all it holds, three to a row. */
const gachaMachine = (g: GachaRow): Screen => {
  let shown = 48;
  return {
    title: g.gachaName,
    look: 'lp-gc',
    async draw(body, host) {
      const items = await gachaItems(g.gachaId).catch(() => []);
      const cost = (bundle: boolean) => {
        const { price, was } = gachaCost(g, bundle);
        return `${price < was ? `<s>${was.toLocaleString()}</s>` : ''}${price.toLocaleString()}`;
      };
      const play = (n: number, bundle: string) =>
        `<div class="lp-gc-play"><p>${n}x</p><button type="button" data-play="${bundle}">${art(`${UI}gachaplay_deco_gem.png`)}${cost(Boolean(bundle))}</button></div>`;
      const own = items.filter((i) => i.gather).length;
      body.innerHTML = `
        <div class="lp-gc-head"><span>${banner(g, host)}</span><h3>${esc(g.gachaName)}</h3><p>${esc(g.gachaDesc)}<br />Gacha machines may dispense the same item.</p></div>
        ${play(1, '')}${play(g.bundleGachaQuantity, '1')}
        ${items.length ? `<h4>Item List ${own}/${items.length}</h4><div class="lp-gc-items"></div>` : ''}`;
      const grid = body.querySelector<HTMLElement>('.lp-gc-items');
      if (grid) {
        pagedGrid(
          grid,
          items,
          (i) => `<figure data-item="${esc(i.itemCode)}" data-own="${i.gather}">${itemArt(i.itemCode, host.game.cdnHost())}${i.grade ? '<em class="lp-rare">RARE</em>' : ''}</figure>`,
          () => undefined,
          'Empty',
          (n) => {
            shown = n;
          },
          shown,
        );
      }
      const buttons = [...body.querySelectorAll<HTMLButtonElement>('[data-play]')];
      for (const b of buttons) b.addEventListener('click', () => void spinGacha(host, g, Boolean(b.dataset.play), buttons));
    },
  };
};

/** Asks, pays and shows what came out. `again`: from the result page, which the next result replaces. */
async function spinGacha(host: ScreenHost, g: GachaRow, bundle: boolean, buttons: HTMLButtonElement[], again = false): Promise<void> {
  const cost = gachaCost(g, bundle).price;
  if (!(await ask(`Play ${g.gachaName} Gacha \nfor ${cost.toLocaleString()} gems?`, 'BUY'))) return;
  buttons.forEach((x) => (x.disabled = true));
  try {
    const rewards = await playGacha(g, bundle);
    host.game.refreshBalances();
    if (again) host.replace(gachaResult(g, bundle, rewards));
    else host.open(gachaResult(g, bundle, rewards));
  } catch (err) {
    await tell(errorText(err));
    buttons.forEach((x) => (x.disabled = false));
  }
}

/** `GachaShopNew_popup`: the prizes on the dark page. */
const gachaResult = (g: GachaRow, bundle: boolean, rewards: GachaReward[]): Screen => ({
  title: 'Gacha',
  bare: true,
  draw(body, host) {
    body.innerHTML = `
      <div class="lp-gr">
        <div class="lp-gacha-result" data-one="${rewards.length === 1}">${rewards
          .map(
            (r, i) => `
          <figure style="--i:${i}">
            ${r.grade ? art(`${UI}gachashop_new_popup_rare_star.png`, 'lp-gr-star') : ''}
            <span class="lp-shop-art">${itemArt(r.itemCode, host.game.cdnHost())}</span>
            <figcaption>${esc(r.itemName)}${r.rewarded ? '' : `<br />${coin('GEM')}+${esc(r.rewardedCoin)}`}</figcaption>
          </figure>`,
          )
          .join('')}</div>
        <button class="lp-gr-again" type="button">${art(`${UI}gachaplay_deco_gem.png`)}${gachaCost(g, bundle).price.toLocaleString()}</button>
        <button class="lp-gr-ok" type="button">OK</button>
      </div>`;
    const again = body.querySelector<HTMLButtonElement>('.lp-gr-again')!;
    again.addEventListener('click', () => void spinGacha(host, g, bundle, [again], true));
    body.querySelector('.lp-gr-ok')!.addEventListener('click', () => host.back());
  },
});

export interface GridEntry {
  label: string;
  /** Address of the picture, or an original icon file below `/ui_assets/`. */
  icon: string;
  /** Red NEW badge (`HomeNew_MenuList_cell.plist` `IMG_NEW_ICON`, `homenew_menu_icon_new.png`). */
  badge?: boolean;
  /** Client's own Profile cell framed by `homenew_menu_profile_line.png`. */
  profile?: boolean;
  run: (host: ScreenHost) => void;
}

/** Icon buttons with captions, as on the MENU and SHOP boards. */
export function iconGrid(host: ScreenHost, entries: readonly GridEntry[]): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'lp-icon-grid';
  nav.innerHTML = entries
    .map((e) => {
      const pic = !e.icon
        ? ''
        : e.profile
          ? `<span class="lp-menu-prof"><span class="lp-menu-prof-clip">${art(/^(\/|https?:)/.test(e.icon) ? e.icon : `/ui_assets/${e.icon}.png`, '', '/ui_assets/UIImage_hd/homenew_menu_profile_common.png')}</span></span>`
          : art(/^(\/|https?:)/.test(e.icon) ? e.icon : `/ui_assets/${e.icon}.png`);
      const dot = e.badge ? `<i class="lp-menu-new" aria-label="New"></i>` : '';
      return `<button type="button">${pic}${dot}<span>${esc(e.label)}</span></button>`;
    })
    .join('');
  [...nav.children].forEach((b, i) => b.addEventListener('click', () => entries[i].run(host)));
  return nav;
}
