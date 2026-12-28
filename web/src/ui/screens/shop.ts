import { itemAssetBasePath } from '../../avatar/itemcode';
import { resolveAssetUrl } from '../../net/urls';
import {
  buyRows,
  buySet,
  dyeBaseShopItems,
  gachaList,
  giftItems,
  interiorItems,
  petBook,
  petItems,
  playGacha,
  priceOf,
  remodelItems,
  roomSets,
  sendGift,
  type GachaReward,
  type ShopRow,
} from '../../net/gameApi';
import { itemName, loadItemNames, searchRows } from '../../net/itemNames';
import { REL_FRIENDS, fetchFriendsSync } from '../../net/socialApi';
import { art, ask, errorText, esc, tell } from '../dom';
import { pagedGrid, tabs, type Screen, type ScreenHost } from './host';

const UI = '/ui_assets/UIImage_hd/';

export const coin = (type: string): string =>
  `<img class="lp-coin" src="${UI}${type === 'CASH' ? 'home_380_icon_cash' : 'home_380_icon_gem'}.png" alt="${type === 'CASH' ? 'Cash' : 'Gems'}" />`;

/** An item's shop picture; an item without one shows its first part. */
export function itemArt(code: string, cdnHost: string): string {
  const base = resolveAssetUrl(itemAssetBasePath(code) ?? '', cdnHost);
  return art(`${base}/dp.png`, '', `${base}/${/^[RG]/.test(code) ? 'fl_l0_a00' : '0_0'}.png`);
}

/** One shop tile: picture, sale mark, price and an owned tick. */
export function shopTile(row: ShopRow, cdnHost: string, picked = false): string {
  const cost = priceOf(row);
  const was = cost < row.price ? `<s>${row.price}</s> ` : '';
  const code = row.petSkinCode || row.elementItemCodes?.[0] || row.itemCode;
  return `
    <button class="lp-shop-tile" type="button" data-item="${esc(row.itemCode)}" ${row.name ? `data-name="${esc(row.name)}"` : ''} data-active="${picked}" ${row.soldout ? 'disabled' : ''} aria-label="${esc(row.name || 'Item')}, ${cost} ${row.paymentType === 'CASH' ? 'Cash' : 'Gems'}">
      <span class="lp-shop-art">${itemArt(code, cdnHost)}
        ${row.sellingIconType === 'SALE' ? '<em>SALE</em>' : row.sellingIconType === 'RARE' ? '<em class="lp-rare">RARE</em>' : ''}
      </span>
      ${row.name ? `<b>${esc(row.name)}</b>` : ''}
      <span class="lp-price">${coin(row.paymentType)}${was}${cost.toLocaleString()}</span>
    </button>`;
}

/** The original's question before a purchase (strings 2001, 2112). */
export const askBuy = (rows: ShopRow[]): Promise<boolean> => {
  const sum = (cash: boolean) =>
    rows.filter((r) => (r.paymentType === 'CASH') === cash).reduce((n, r) => n + priceOf(r), 0).toLocaleString();
  const parts = [rows.some((r) => r.paymentType !== 'CASH') ? `${sum(false)} gems` : '', rows.some((r) => r.paymentType === 'CASH') ? `${sum(true)} Cash` : ''];
  return ask(`Would you like to purchase \nthe item(s) for ${parts.filter(Boolean).join(' and ')}?`, 'BUY');
};

/** Asks, buys and reports; returns whether the purchase went through. */
async function purchase(host: ScreenHost, rows: ShopRow[], buy: () => Promise<unknown>, done = 'Purchase Complete!'): Promise<boolean> {
  if (!(await askBuy(rows))) return false;
  try {
    await buy();
  } catch (err) {
    await tell(errorText(err));
    return false;
  }
  host.game.refreshBalances();
  await tell(done);
  return true;
}

export const searchBox = (value = '', id = ''): string =>
  `<input class="sb-input lp-shop-search" ${id && `id="${id}"`} type="search" enterkeyhint="search" maxlength="60" placeholder="Search" aria-label="Search" value="${esc(value)}" />`;

/** Calls `run` with the text once typing pauses; a word still being composed waits. */
export function onSearch(input: HTMLInputElement, run: (query: string) => void): void {
  let timer = 0;
  input.addEventListener('input', (e) => {
    clearTimeout(timer);
    if (!(e as InputEvent).isComposing) timer = window.setTimeout(() => run(input.value.trim()), 300);
  });
  input.addEventListener('compositionend', () => input.dispatchEvent(new Event('input')));
}

/** The rows that match, with their names filled in. */
export async function findRows<T extends { itemCode: string; name?: string }>(rows: T[], query: string): Promise<T[]> {
  await loadItemNames(rows.filter((r) => !r.name).map((r) => r.itemCode));
  const found = searchRows(rows, query);
  for (const r of found) r.name = itemName(r);
  return found;
}

/** A shop with tabs of tiles that are bought one at a time; the search looks through every tab. */
function tileShop(
  title: string,
  tabList: ReadonlyArray<readonly [string, string]>,
  load: (tab: string) => Promise<ShopRow[]>,
  onTap: (row: ShopRow, host: ScreenHost) => void | Promise<void>,
  look = 'lp-theme-navy',
): Screen {
  return {
    title,
    look,
    async draw(body, host) {
      body.innerHTML = `${searchBox()}<div class="sb-subtabs"></div><div class="lp-shop-grid"></div>`;
      const [box, bar, grid] = [...body.children] as [HTMLInputElement, HTMLElement, HTMLElement];
      let turn = 0;
      const fill = async (rows: () => Promise<ShopRow[]>, empty?: string) => {
        const mine = ++turn;
        grid.innerHTML = '<div class="sb-empty">Loading</div>';
        try {
          const list = await rows();
          if (mine === turn) pagedGrid(grid, list, (r) => shopTile(r, host.game.cdnHost()), (r) => void onTap(r, host), empty);
        } catch (err) {
          if (mine === turn) grid.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
        }
      };
      let tab = '';
      tabs(bar, tabList, (id) => {
        tab = id;
        void fill(() => load(id));
      });
      bar.hidden = tabList.length < 2;
      onSearch(box, (query) => {
        bar.hidden = Boolean(query) || tabList.length < 2;
        if (!query) void fill(() => load(tab));
        else void fill(async () => findRows((await Promise.all(tabList.map(([id]) => load(id)))).flat(), query), 'No results found.');
      });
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
    await purchase(host, [r], () => buyRows('interior', [r]), 'Purchase complete!\nTry placing a pet item in your room and call over your new furry friend.');
  },
);

export const petShop: Screen = {
  title: petTiles.title,
  look: 'lp-theme-navy',
  draw(body, host) {
    void petTiles.draw(body, host);
    body.insertAdjacentHTML('afterbegin', '<button class="lp-bar" type="button" data-book><span>Minipet Book</span></button>');
    body.querySelector('[data-book]')!.addEventListener('click', () => host.open(petBookScreen));
  },
};

/** The pet book: every species, and which of them live here. */
export const petBookScreen: Screen = {
  title: 'Minipet Book',
  look: 'lp-theme-navy',
  draw(body, host) {
    body.innerHTML = '<div class="sb-subtabs"></div><div class="lp-shop-grid"></div>';
    const [bar, grid] = [...body.children] as HTMLElement[];
    let current = '';
    const show = async (kind: string) => {
      current = kind;
      grid.innerHTML = '<div class="sb-empty">Loading</div>';
      try {
        const rows = await petBook(kind);
        if (current !== kind) return;
        grid.innerHTML = rows.length
          ? rows
              .map((p) => {
                const mine = p.petId !== '0' || p.interiorOwnYn;
                return `<figure class="lp-shop-tile" data-locked="${!mine}"><span class="lp-shop-art">${itemArt(p.skinCode, host.game.cdnHost())}</span><b>${esc(p.petName || p.raceNm)}</b><span class="lp-price">${p.petId !== '0' ? `Lv. ${p.level}` : mine ? 'Owned' : '-'}</span></figure>`;
              })
              .join('')
          : '<div class="sb-empty">Empty</div>';
      } catch (err) {
        if (current === kind) grid.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
      }
    };
    tabs(bar, [['MYPET', 'My Pets'], ['UDOG', 'Dog'], ['UCAT', 'Cat'], ['URIDE', 'Ride']], (id) => void show(id));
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
    const show = async (kind: string) => {
      let rows: ShopRow[] = [];
      try {
        rows = await remodelItems(kind);
      } catch (err) {
        list.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
        return;
      }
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
      list.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) =>
        b.addEventListener('click', async () => {
          const r = rows[Number(b.dataset.i)];
          if (await purchase(host, [r], () => buyRows('interior', [r]))) void show(kind);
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

export const gachaShop: Screen = {
  title: 'Gacha',
  look: 'lp-theme-gacha',
  async draw(body, host) {
    const list = await gachaList();
    body.innerHTML = list.length
      ? list
          .map(
            (g, i) => `
          <article class="lp-gacha">
            <div class="lp-gacha-banner">${g.gachaMainBannerImageUrl ? art(resolveAssetUrl(`/${g.gachaMainBannerImageUrl.replace(/^\//, '')}`, host.game.cdnHost())) : ''}</div>
            <h3>${esc(g.gachaName)}</h3>
            <p class="sb-hint">${esc(g.gachaDesc)}<br />Gacha machines may dispense the same item.</p>
            <div class="sb-btn-row">
              <button class="lp-btn lp-btn-blue" type="button" data-play="${i}">1x ${coin('GEM')}${g.price.toLocaleString()}</button>
              <button class="lp-btn lp-btn-coral" type="button" data-play="${i}" data-bundle="1">${g.bundleGachaQuantity}x ${coin('GEM')}${g.bundlePrice.toLocaleString()}</button>
            </div>
          </article>`,
          )
          .join('')
      : '<div class="sb-empty">Empty</div>';
    const buttons = [...body.querySelectorAll<HTMLButtonElement>('[data-play]')];
    for (const b of buttons) {
      b.addEventListener('click', async () => {
        const g = list[Number(b.dataset.play)];
        const bundle = Boolean(b.dataset.bundle);
        const cost = bundle ? g.bundlePrice : g.price;
        if (!(await ask(`Would you like to purchase ${g.gachaName} for ${cost.toLocaleString()} gems?`, 'BUY'))) return;
        buttons.forEach((x) => (x.disabled = true));
        try {
          const rewards = await playGacha(g, bundle);
          host.game.refreshBalances();
          host.open(gachaResult(rewards));
        } catch (err) {
          await tell(errorText(err));
          buttons.forEach((x) => (x.disabled = false));
        }
      });
    }
  },
};

function gachaResult(rewards: GachaReward[]): Screen {
  return {
    title: 'Gacha',
    look: 'lp-theme-gacha',
    draw(body, host) {
      body.innerHTML = `
        <div class="lp-gacha-result" data-one="${rewards.length === 1}">
          ${rewards
            .map(
              (r, i) => `
            <figure style="--i:${i}" data-rare="${r.grade !== ''}">
              <span class="lp-shop-art">${itemArt(r.itemCode, host.game.cdnHost())}${r.grade ? '<em class="lp-rare">RARE</em>' : ''}</span>
              <figcaption>${esc(r.itemName)}${r.rewarded ? '' : `<br />${coin('GEM')}+${esc(r.rewardedCoin)}`}</figcaption>
            </figure>`,
            )
            .join('')}
        </div>
        <button class="lp-btn lp-btn-green" type="button">OK</button>`;
      body.querySelector('button')?.addEventListener('click', () => host.back());
    },
  };
}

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
