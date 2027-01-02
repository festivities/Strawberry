/**
 * 1:1 Interior Shop (`InteriorShop.plist`, `InteriorShopCell.plist`, `Interior_2depth_cell.plist`).
 * Static-confirmed [S] against `NaInteriorShopLayer` (`0x1a109a4`, `0x1a305e0`, `0x1a40d58`, `0x1a100e8`,
 * `0x1a103d0`, `0x1a10684`, `kShopInteriorCategoryCodes` `0x15ee8a4..0x15eeb1c`).
 */

import { soundEngine } from '../../audio/soundEngine';
import { itemAssetBasePath } from '../../avatar/itemcode';
import { buyRows, interiorItems, priceOf, type ShopRow } from '../../net/gameApi';
import { fillVisibleTileNames, itemName, loadItemNames, searchRows } from '../../net/itemNames';
import { TabCache, clearTileShopCaches } from '../../net/shopCache';
import { resolveAssetUrl } from '../../net/urls';
import { interiorFiles, parseInteriorInfo, type InteriorInfo } from '../../world/interior';
import { art, ask, errorText, esc, tell } from '../dom';
import { bindHScrollStrip, bindVScroll, hscrollChromeHtml, vscrollChromeHtml } from '../hscroll';
import { pagedGrid, type Screen } from './host';
import {
  askBuy,
  coin,
  itemArt,
  itemArtFallback,
  onSearch,
  orderRows,
  shopToolsHtml,
  syncSortButton,
  type ShopOrder,
} from './shop';

const UI = '/ui_assets/UIImage_hd/';
const RECENT_STORAGE_PREFIX = 'strawberry.interior.recent.';
const RECENT_MAX = 30;

export interface InteriorGroup {
  id: string;
  label: string;
  icon: string;
  /** Direct server category code (`URCMD`), `'RECENT'` for client-local history, or `null` for 2-depth sub-tabs. */
  direct: string | null;
  subtabs: ReadonlyArray<readonly [string, string]>;
}

/**
 * Exact 1:1 `InteriorShop.plist` `GROUP_MENU_01` + `NaInteriorShopLayer::CButtonHandler` (`0x1a305e0`)
 * + `kShopInteriorCategoryCodes` (`0x15ee8a4..0x15eeb1c`) + `CUIStringTable` `2139..2155` [S].
 */
export const INTERIOR_GROUPS: readonly InteriorGroup[] = [
  { id: 'best', label: 'Recommended', icon: 'interior_deco_best', direct: 'URCMD', subtabs: [] },
  {
    id: 'furniture',
    label: 'Furniture',
    icon: 'interior_deco_category_02',
    direct: null,
    subtabs: [
      ['UTABL', 'Tables'],
      ['UCHAIR', 'Chairs'],
      ['UBAD', 'Beds'],
      ['UDRES', 'Storage'],
      ['UKICH', 'Kitchen'],
      ['UBATH', 'Bath'],
    ],
  },
  {
    id: 'electronics',
    label: 'Electronics',
    icon: 'interior_deco_category_03',
    direct: null,
    subtabs: [
      ['UMEDIA', 'Multimedia'],
      ['UPROD', 'Appliances'],
    ],
  },
  {
    id: 'decor',
    label: 'Accessories',
    icon: 'interior_deco_category_04',
    direct: null,
    subtabs: [
      ['UPROP', 'Accessories'],
      ['UPLANT', 'Plants'],
      ['UFOOD', 'Food'],
    ],
  },
  {
    id: 'surface',
    label: 'Wallpaper & Flooring',
    icon: 'interior_deco_category_05',
    direct: null,
    subtabs: [
      ['UWLPP', 'Wallpaper'],
      ['UFLOR', 'Flooring'],
    ],
  },
  {
    id: 'roomparts',
    label: 'Windows & Doors',
    icon: 'interior_deco_category_06',
    direct: null,
    subtabs: [
      ['UWNDW', 'Window'],
      ['UDOOR', 'Door'],
      ['UWLDC', 'Wall Decoration'],
      ['UFLDC', 'Floor Accessory'],
    ],
  },
  { id: 'recent', label: 'Recently Viewed', icon: 'interiorshop_deco_recently_item', direct: 'RECENT', subtabs: [] },
];

/** Flat list of all 18 server-side Interior Shop categories (used for full-catalog search). */
export const ROOM_TABS: ReadonlyArray<readonly [string, string]> = INTERIOR_GROUPS.flatMap((g) =>
  g.direct && g.direct !== 'RECENT' ? [[g.direct, g.label] as const] : [...g.subtabs],
);

const interiorCache = new TabCache<ShopRow>({ tileShop: true });
const infoCache = new Map<string, Promise<InteriorInfo | null>>();

function fetchInteriorMeta(code: string, cdnHost: string): Promise<InteriorInfo | null> {
  const base = itemAssetBasePath(code);
  if (!base) return Promise.resolve(null);
  const url = resolveAssetUrl(`${base}/1409_iteminfo.artsitem`, cdnHost);
  let p = infoCache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.text() : ''))
      .then((txt) => (txt ? parseInteriorInfo(txt) : null))
      .catch(() => null);
    infoCache.set(url, p);
  }
  return p;
}

/** Resolves the sprite URL and mirror flag for an interior item preview at `world/interior` direction `dir` (0=FR,1=BR,2=BL,3=FL). */
export function interiorPreviewSprite(
  code: string,
  dir: number,
  cdnHost: string,
  info: InteriorInfo | null,
): { url: string; fallback: string; mirror: boolean } {
  const base = resolveAssetUrl(itemAssetBasePath(code) ?? '', cdnHost);
  const dp = `${base}/dp.png`;
  if (/^R.WA/.test(code)) return { url: `${base}/wall_l_1.png`, fallback: dp, mirror: dir === 0 };
  if (/^R.TI/.test(code)) return { url: `${base}/tile_1.png`, fallback: dp, mirror: false };
  if (/^G.BP/.test(code)) return { url: `${base}/pattern_1.png`, fallback: dp, mirror: false };
  const idx = ((dir % 4) + 4) % 4;
  if (!info) {
    return { url: `${base}/${itemArtFallback(code)}`, fallback: dp, mirror: idx === 0 || idx === 1 };
  }
  const files = interiorFiles(info.dirMask, idx);
  if (files.length > 0) {
    return { url: `${base}/${files[0].file}`, fallback: dp, mirror: files[0].flip };
  }
  return { url: `${base}/${itemArtFallback(code)}`, fallback: dp, mirror: idx === 0 || idx === 1 };
}

/** Returns the list of facing indices (`0=FR, 1=BR, 2=BL, 3=FL`) to cycle on tap (`RotateNext` `0x29eebcc` [S]). */
export function interiorRotationSteps(code: string, info: InteriorInfo | null): number[] {
  if (/^R.(TI|WA)|^G.BP/.test(code)) return [3];
  if (!info) return [3, 0];
  if (info.turns === 4) return [3, 0, 1, 2];
  if (info.turns === 2) return [3, 0];
  return [3];
}

function readRecent(aid: string): ShopRow[] {
  if (!aid || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${RECENT_STORAGE_PREFIX}${aid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ShopRow[]).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function recordRecent(aid: string, row: ShopRow): void {
  if (!aid || !row.itemCode || typeof localStorage === 'undefined') return;
  try {
    const prev = readRecent(aid).filter((r) => r.itemCode !== row.itemCode);
    prev.unshift(row);
    localStorage.setItem(`${RECENT_STORAGE_PREFIX}${aid}`, JSON.stringify(prev.slice(0, RECENT_MAX)));
  } catch {
    // Storage unavailable or full; non-fatal.
  }
}

/** Searches across all 18 Interior Shop categories (including Appliances `UPROD` and Accessories `UPROP`), deduplicating by `itemCode`. */
export async function searchAllInteriorTabs(
  query: string,
  aid: string,
  load: (tab: string) => Promise<ShopRow[]> = interiorItems,
): Promise<ShopRow[]> {
  const lists = await Promise.all(ROOM_TABS.map(([id]) => interiorCache.get(id, () => load(id), aid)));
  const seen = new Set<string>();
  const unique: ShopRow[] = [];
  for (const list of lists) {
    for (const r of list) {
      if (seen.has(r.itemCode)) continue;
      seen.add(r.itemCode);
      unique.push(r);
    }
  }
  await loadItemNames(unique.filter((r) => !r.name).map((r) => r.itemCode));
  return searchRows(unique, query).map((r) => (r.name ? r : { ...r, name: itemName(r) }));
}

/** Formats a Cherry `sellingEnd` Unix-ms timestamp (or passes through a formatted string) for `IMG_DEADLINE` (`t2056` [S]). */
export function formatSaleDeadline(raw?: string | number): string {
  if (raw === undefined || raw === null) return '';
  const text = String(raw).trim();
  if (!text) return '';
  if (/^\d{10,15}$/.test(text)) {
    const ms = text.length <= 10 ? Number(text) * 1000 : Number(text);
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const month = d.toLocaleString('en-US', { month: 'short' });
      const day = d.getDate();
      const hour24 = d.getHours();
      const hour12 = hour24 % 12 || 12;
      const min = String(d.getMinutes()).padStart(2, '0');
      const ampm = hour24 >= 12 ? 'pm' : 'am';
      return `Sale ends: ${String(hour12).padStart(2, '0')}:${min} ${ampm}, ${month} ${day}`;
    }
  }
  return `Sale ends: ${text}`;
}

function interiorFlagHtml(row: ShopRow): string {
  switch (row.sellingIconType) {
    case 'SALE':
      return '<em class="lp-flag-sale">SALE</em>';
    case 'RARE':
      return '<em class="lp-rare">RARE</em>';
    case 'LIMIT':
      return '<em class="lp-flag-limit">LIMIT</em>';
    case 'NEW':
      return '<em class="lp-flag-new">NEW</em>';
    case 'HOT':
      return '<em class="lp-flag-hot">HOT</em>';
    default:
      return '';
  }
}

function interiorTile(row: ShopRow, cdnHost: string, picked: boolean): string {
  const cost = priceOf(row);
  const discounted = cost < row.price;
  const code = row.petSkinCode || row.elementItemCodes?.[0] || row.itemCode;
  const label = itemName(row);
  const animated = row.specialEffects === 'ANIMATION' || row.sellingIconType === 'RARE';
  return `
    <button class="lp-shop-tile lp-int-tile" type="button" data-item="${esc(row.itemCode)}" ${label ? `data-name="${esc(label)}"` : ''} data-active="${picked}" ${row.soldout ? 'disabled' : ''} aria-label="${esc(label || 'Item')}, ${cost} ${row.paymentType === 'CASH' ? 'Cash' : 'Gems'}">
      <span class="lp-shop-art">${itemArt(code, cdnHost)}
        ${interiorFlagHtml(row)}
        ${animated ? `<img class="lp-int-ani-icon" src="${UI}common_deco_animation_icon.png" alt="" />` : ''}
      </span>
      <b class="lp-tile-name">${esc(label)}</b>
      <span class="lp-price ${discounted ? 'is-sale' : ''}">${coin(row.paymentType)}${discounted ? `<s>${row.price.toLocaleString()}</s> ` : ''}${cost.toLocaleString()}</span>
    </button>`;
}

/** 1:1 `InteriorShop.plist` screen with preview stage, 2-depth category bar (all 18 tabs + Recently Viewed), search, Asc/Desc sort, and BUY flow. */
export function createInteriorShop(loadTab: (tab: string) => Promise<ShopRow[]> = interiorItems): Screen {
  let saved: {
    groupId: string;
    subCat: string;
    query: string;
    order: ShopOrder;
    shown: number;
    scrollTop: number;
    selectedCode: string;
  } | null = null;
  let scrollEl: HTMLElement | null = null;
  let currentGroupId = 'best';
  let currentSubCat = 'URCMD';
  let currentQuery = '';
  let currentOrder: ShopOrder = 'asc';
  let currentShown = 48;
  let selected: ShopRow | null = null;

  return {
    title: 'Interior',
    look: 'lp-theme-navy lp-int-shop',
    hide(gone) {
      if (gone) {
        saved = null;
        selected = null;
      } else if (scrollEl) {
        saved = {
          groupId: currentGroupId,
          subCat: currentSubCat,
          query: currentQuery,
          order: currentOrder,
          shown: currentShown,
          scrollTop: scrollEl.scrollTop,
          selectedCode: selected?.itemCode ?? '',
        };
      }
      scrollEl = null;
    },
    async draw(body, host) {
      const restore = saved;
      saved = null;
      currentGroupId = restore?.groupId ?? 'best';
      currentSubCat = restore?.subCat ?? 'URCMD';
      currentQuery = restore?.query ?? '';
      currentOrder = restore?.order ?? 'asc';
      currentShown = restore?.shown ?? 48;
      selected = null;

      body.innerHTML = `
        <div class="lp-int-stage">
          <button class="lp-int-preview" type="button" aria-label="Rotate preview"></button>
          <p class="lp-int-caption"></p>
          <span class="lp-int-deadline" hidden></span>
        </div>
        <div class="lp-int-catwrap">
          <div class="lp-int-catbar" role="tablist" aria-label="Interior categories">
            ${INTERIOR_GROUPS.map(
              (g) => `<button class="lp-int-caticon" type="button" role="tab" data-group="${esc(g.id)}" aria-label="${esc(g.label)}" title="${esc(g.label)}">
                <img class="lp-off" src="${UI}${g.icon}.png" alt="" />
                <img class="lp-on" src="${UI}${g.icon}_on.png" alt="" />
              </button>`,
            ).join('')}
          </div>
          <div class="lp-int-subbar" hidden>
            <button class="lp-int-subback" type="button" aria-label="Back to categories">
              <img src="${UI}common_btn_interior_back_01.png" alt="" />
            </button>
            <div class="lp-int-subtrack" role="tablist" aria-label="Subcategories"></div>
            ${hscrollChromeHtml('Scroll subcategories')}
          </div>
        </div>
        ${shopToolsHtml(currentQuery, currentOrder)}
        <div class="lp-int-scroll-wrap">
          <div class="lp-int-scroll">
            <div class="lp-shop-grid lp-int-grid"></div>
          </div>
          ${vscrollChromeHtml('Scroll Interior Shop')}
        </div>
        <footer class="lp-int-footer">
          <button class="lp-int-buy" type="button" disabled>BUY</button>
        </footer>`;

      const stagePreview = body.querySelector<HTMLButtonElement>('.lp-int-preview')!;
      const stageCaption = body.querySelector<HTMLElement>('.lp-int-caption')!;
      const stageDeadline = body.querySelector<HTMLElement>('.lp-int-deadline')!;
      const catWrap = body.querySelector<HTMLElement>('.lp-int-catwrap')!;
      const catBar = body.querySelector<HTMLElement>('.lp-int-catbar')!;
      const subBar = body.querySelector<HTMLElement>('.lp-int-subbar')!;
      const subBack = body.querySelector<HTMLButtonElement>('.lp-int-subback')!;
      const subTrack = body.querySelector<HTMLElement>('.lp-int-subtrack')!;
      const searchBox = body.querySelector<HTMLInputElement>('.lp-shop-search')!;
      const sortBtn = body.querySelector<HTMLButtonElement>('[data-shop-sort]')!;
      const scrollWrap = body.querySelector<HTMLElement>('.lp-int-scroll-wrap')!;
      const scrollArea = body.querySelector<HTMLElement>('.lp-int-scroll')!;
      const grid = body.querySelector<HTMLElement>('.lp-int-grid')!;
      const buyBtn = body.querySelector<HTMLButtonElement>('.lp-int-buy')!;
      scrollEl = scrollArea;

      const syncVScroll = bindVScroll(scrollWrap, scrollArea);
      const syncSubHScroll = bindHScrollStrip(subBar, subTrack);
      const aid = () => host.game.aid();
      const cdn = () => host.game.cdnHost();

      let previewDirIdx = 0;
      let previewSteps: number[] = [3];
      let previewInfo: InteriorInfo | null = null;
      let previewToken = 0;
      let turn = 0;

      const renderPreviewImg = () => {
        if (!selected) {
          stagePreview.innerHTML = '';
          stageCaption.textContent = '';
          stageDeadline.hidden = true;
          buyBtn.disabled = true;
          return;
        }
        const code = selected.petSkinCode || selected.elementItemCodes?.[0] || selected.itemCode;
        const dir = previewSteps[previewDirIdx % previewSteps.length] ?? 3;
        const spr = interiorPreviewSprite(code, dir, cdn(), previewInfo);
        stagePreview.innerHTML = art(spr.url, spr.mirror ? 'lp-int-sprite is-mirror' : 'lp-int-sprite', spr.fallback);
        stageCaption.textContent = itemName(selected) || selected.itemCode;
        const deadline = formatSaleDeadline(selected.sellingEnd);
        if (deadline) {
          stageDeadline.textContent = deadline;
          stageDeadline.hidden = false;
        } else {
          stageDeadline.hidden = true;
        }
        buyBtn.disabled = Boolean(selected.soldout);
      };

      const selectRow = (row: ShopRow | null, userTap: boolean) => {
        selected = row;
        previewDirIdx = 0;
        previewInfo = null;
        previewSteps = row ? interiorRotationSteps(row.itemCode, null) : [0];
        grid.querySelectorAll<HTMLElement>('.lp-int-tile').forEach((el) => {
          el.dataset.active = String(Boolean(row && el.dataset.item === row.itemCode));
        });
        renderPreviewImg();
        if (!row) return;
        if (userTap) recordRecent(aid(), row);
        const myToken = ++previewToken;
        const code = row.petSkinCode || row.elementItemCodes?.[0] || row.itemCode;
        void fetchInteriorMeta(code, cdn()).then((info) => {
          if (myToken !== previewToken || selected?.itemCode !== row.itemCode) return;
          previewInfo = info;
          previewSteps = interiorRotationSteps(code, info);
          renderPreviewImg();
        });
        if (!itemName(row)) {
          void loadItemNames([row.itemCode])
            .then(() => {
              if (myToken !== previewToken || selected?.itemCode !== row.itemCode) return;
              stageCaption.textContent = itemName(row) || row.itemCode;
            })
            .catch(() => undefined);
        }
      };

      stagePreview.addEventListener('click', () => {
        if (!selected || previewSteps.length <= 1) return;
        previewDirIdx = (previewDirIdx + 1) % previewSteps.length;
        soundEngine.playClipSound(73);
        renderPreviewImg();
      });

      const syncCategoryChrome = () => {
        catWrap.hidden = Boolean(currentQuery);
        const group = INTERIOR_GROUPS.find((g) => g.id === currentGroupId) ?? INTERIOR_GROUPS[0];
        const inSub = group.direct === null;
        catBar.hidden = inSub;
        subBar.hidden = !inSub;
        catBar.querySelectorAll<HTMLElement>('[data-group]').forEach((btn) => {
          const on = btn.dataset.group === group.id;
          btn.dataset.active = String(on);
          btn.setAttribute('aria-selected', String(on));
        });
        if (inSub) {
          subTrack.innerHTML = group.subtabs
            .map(
              ([code, label]) =>
                `<button class="lp-int-subtab" type="button" role="tab" data-cat="${esc(code)}" data-active="${code === currentSubCat}" aria-selected="${code === currentSubCat}">${esc(label)}</button>`,
            )
            .join('');
          subTrack.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const code = btn.dataset.cat ?? '';
              if (!code || code === currentSubCat) return;
              currentSubCat = code;
              subTrack.querySelectorAll<HTMLElement>('[data-cat]').forEach((b) => {
                const active = b.dataset.cat === code;
                b.dataset.active = String(active);
                b.setAttribute('aria-selected', String(active));
              });
              void loadActive();
            });
          });
          const activeBtn = subTrack.querySelector<HTMLElement>('[data-active="true"]');
          activeBtn?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
          syncSubHScroll();
        }
      };

      const fill = async (
        loaderFn: () => Promise<readonly ShopRow[]>,
        empty: string,
        initialCount = 48,
        restoreTop = 0,
        wantSelectCode = '',
      ) => {
        const mine = ++turn;
        grid.innerHTML = '<div class="sb-empty">Loading</div>';
        syncVScroll();
        try {
          const list = orderRows(await loaderFn(), currentOrder);
          if (mine !== turn) return;
          const initialPick =
            (wantSelectCode ? list.find((r) => r.itemCode === wantSelectCode) : null) ?? list[0] ?? null;
          selectRow(initialPick, false);
          pagedGrid(
            grid,
            list,
            (r) => interiorTile(r, cdn(), r.itemCode === selected?.itemCode),
            (r) => selectRow(r, true),
            empty,
            (n) => {
              currentShown = n;
              fillVisibleTileNames(grid);
              syncVScroll();
            },
            initialCount,
          );
          if (restoreTop > 0) scrollArea.scrollTop = restoreTop;
          syncVScroll();
        } catch (err) {
          if (mine === turn) {
            selectRow(null, false);
            grid.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
            syncVScroll();
          }
        }
      };

      const loadActive = (initialCount = 48, restoreTop = 0, wantSelectCode = '') => {
        currentShown = initialCount;
        if (restoreTop === 0) scrollArea.scrollTop = 0;
        syncCategoryChrome();
        if (currentQuery) {
          return fill(
            () => searchAllInteriorTabs(currentQuery, aid(), loadTab),
            'No results found.',
            initialCount,
            restoreTop,
            wantSelectCode,
          );
        }
        if (currentSubCat === 'RECENT') {
          return fill(() => Promise.resolve(readRecent(aid())), 'No recently viewed items.', initialCount, restoreTop, wantSelectCode);
        }
        return fill(
          () => interiorCache.get(currentSubCat, () => loadTab(currentSubCat), aid()),
          'Empty',
          initialCount,
          restoreTop,
          wantSelectCode,
        );
      };

      catBar.querySelectorAll<HTMLButtonElement>('[data-group]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const g = INTERIOR_GROUPS.find((x) => x.id === btn.dataset.group);
          if (!g) return;
          currentGroupId = g.id;
          currentSubCat = g.direct ?? g.subtabs[0][0];
          void loadActive();
        });
      });

      subBack.addEventListener('click', () => {
        currentGroupId = 'best';
        currentSubCat = 'URCMD';
        void loadActive();
      });

      sortBtn.addEventListener('click', () => {
        currentOrder = currentOrder === 'asc' ? 'desc' : 'asc';
        syncSortButton(sortBtn, currentOrder);
        void loadActive();
      });

      onSearch(searchBox, (query) => {
        currentQuery = query;
        void loadActive();
      });

      buyBtn.addEventListener('click', async () => {
        if (!selected || selected.soldout) return;
        if (host.game.inRoomParty?.()) {
          await tell("You can't buy interior items during a room party.");
          return;
        }
        if (!(await askBuy([selected], cdn()))) return;
        buyBtn.disabled = true;
        try {
          await buyRows('interior', [selected]);
        } catch (err) {
          await tell(errorText(err));
          buyBtn.disabled = false;
          return;
        }
        clearTileShopCaches();
        host.game.refreshBalances();
        buyBtn.disabled = false;
        const goEdit = await ask(
          'Purchased!\nYou can put this in your room now or continue shopping.',
          'EDIT ROOM',
          'OK',
        );
        if (goEdit) host.game.openRoomEdit?.();
      });

      await loadActive(currentShown, restore?.scrollTop ?? 0, restore?.selectedCode ?? '');
    },
  };
}

export const interiorShop: Screen = createInteriorShop();
