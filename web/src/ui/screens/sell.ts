import { isAnimalOnly, itemSlot } from '../../avatar/itemcode';
import { fetchAvatarInfo, fetchClosetItems } from '../../net/avatarApi';
import { api } from '../../net/gameApi';
import { fetchInteriorInventory, fetchUsedByFloor } from '../../net/roomApi';
import { itemName, loadItemNames } from '../../net/itemNames';
import { art, esc, icon, toast, whileBusy } from '../dom';
import { EDIT_GROUPS } from '../roomView';
import { guard } from './garden';
import { pagedGrid, type Screen } from './host';
import { itemArt } from './shop';

interface Sale {
  code: string;
  seq: string;
  /** What the server pays; 0 for gifts. */
  price: number;
  /** Worn, or standing in a room: shown, but the server refuses the whole sale over one such piece. */
  inUse?: boolean;
  dyed?: boolean;
  /** Its category: the slot of clothes, the server's code of furniture. */
  type?: string;
}
type Kind = 'closet' | 'interior';

const load = {
  closet: async (aid: string): Promise<Sale[]> => {
    const [all, me] = await Promise.all([fetchClosetItems(), fetchAvatarInfo(aid)]);
    const worn = new Set(me.items.map((i) => i.cd));
    return (
      all.inventoryList
        .map((i) => ({ code: i.itemCode, seq: i.invenSeq, price: i.price, dyed: i.dyeType > 0, type: itemSlot(i.itemCode) }))
        // Parts of the face are not offered [S] `CNaClosetDelLayer::SetItemList` 0x20434ec.
        .filter((r) => !['HE', 'EB', 'EY', 'NO', 'MO'].includes(r.type))
        .map((r) => ({ ...r, inUse: worn.has(r.code) }))
    );
  },
  interior: async (): Promise<Sale[]> => {
    const [all, used] = await Promise.all([fetchInteriorInventory(), fetchUsedByFloor()]);
    const placed = new Set(used.flat().map(String));
    return all.map((i) => ({ code: i.cd, seq: i.seq, price: i.price, inUse: placed.has(i.seq), type: i.categoryCode }));
  },
};

/** `ClosetEdit.plist` CHK_ITEM01 to 07: picture, name, slots; the first after "All" also takes what no other one has. */
const CLOTHES = [
  ['shop_imgtxt_all', 'All', ''],
  ['fashion_deco_02', 'Hair', ''],
  ['fashion_deco_03', 'Dress', 'ON'],
  ['fashion_deco_04', 'Top', 'TO'],
  ['fashion_deco_05', 'Bottoms', 'PA'],
  ['fashion_deco_06', 'Shoes', 'SH'],
  ['fashion_deco_07', 'Accessories', 'AH AE'],
] as const;
const inClothes = (type: string, at: number): boolean => at === 0 || (at === 1 ? !CLOTHES.some(([, , slots]) => slots.split(' ').includes(type)) : CLOTHES[at][2].split(' ').includes(type));

/**
 * All but one of each thing, for "Organize" [S] `CDressInvenV15::GetOverlapInvenSortList` 0x196c550. What is in use or was
 * dyed is never picked by itself.
 */
export function excess<T extends Sale>(rows: readonly T[]): T[] {
  const byCode = new Map<string, T[]>();
  for (const r of rows) byCode.set(r.code, [...(byCode.get(r.code) ?? []), r]);
  return [...byCode.values()].flatMap((same) => {
    const spare = same.filter((r) => !r.inUse && !r.dyed);
    return spare.length === same.length ? spare.slice(1) : spare;
  });
}

/** In hundreds, one after the other [S] `ReqDeleteAndRecyclingSelectItems` 0x2042fb0: the server refuses a longer list whole. */
export async function sell(kind: Kind, rows: Sale[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 100) {
    await api(kind === 'closet' ? '/v4/inven/recycle/closet/v2' : '/v4/inven/recycle/interior', {
      recycleItems: rows.slice(i, i + 100).map((r) =>
        kind === 'closet' ? { invenSeq: Number(r.seq), itemCode: r.code, count: 1 } : { invenSeq: Number(r.seq), exepectedPrice: r.price, price: r.price },
      ),
    });
  }
}

const TIP = 'strawberry.recycle-tip';

/**
 * Sells owned things back for Gems [S] `ClosetEdit.plist`, `InteriorItemDelete.plist`, `CNaClosetDelLayer::CButtonHandler`
 * 0x204442c: the button first opens the list of what was chosen (`NaRecycleListLayer`, `RecycleList.plist`), and sells once it
 * is open. With nothing chosen and more than one of something, "Organize" chooses the rest (`CheckBtnState` 0x1fe8f0c).
 */
export const sellScreen = (kind: Kind, sold: () => void): Screen => ({
  title: 'RECYCLE',
  look: `lp-theme-navy lp-sell${kind === 'closet' ? ' is-closet' : ''}`,
  async draw(body, host) {
    body.innerHTML = `
      <nav class="lp-edit-cats"></nav><div class="lp-shop-grid lp-grow"></div>
      <div class="lp-recycle-footer"><span></span><button class="lp-closet-save" type="button" disabled><i></i><b></b></button></div>`;
    const sheet = body.closest<HTMLElement>('.lp-screen')!;
    const bar = body.querySelector<HTMLElement>('.lp-edit-cats')!;
    const grid = body.querySelector<HTMLElement>('.lp-shop-grid')!;
    const total = body.querySelector<HTMLElement>('.lp-recycle-footer span')!;
    const button = body.querySelector<HTMLButtonElement>('.lp-recycle-footer button')!;
    const picked = new Set<Sale>();
    let rows: Sale[] = [];
    let shown: Sale[] = [];
    let extra: Sale[] = [];
    let list: HTMLElement | null = null;
    let group = 0;
    let type = '';
    let animal = false;

    const count = () => {
      const organize = !list && !picked.size && extra.length > 0;
      const sum = [...(organize ? extra : picked)].reduce((n, r) => n + r.price, 0);
      total.innerHTML = `${art('/ui_assets/UIImage_hd/gachaplay_deco_gem.png')}${sum.toLocaleString()}`;
      button.disabled = !organize && !picked.size;
      button.querySelector('i')!.textContent = organize ? 'Organize' : 'RECYCLE';
      button.querySelector('b')!.textContent = picked.size ? String(picked.size) : '';
    };
    const mark = (r: Sale, el: Element) => {
      el.setAttribute('data-active', String(picked.has(r)));
      el.setAttribute('aria-pressed', String(picked.has(r)));
    };
    const toggle = (r: Sale, el: HTMLElement) => {
      if (r.inUse) return;
      if (!picked.delete(r)) picked.add(r);
      mark(r, el);
      count();
    };
    const closeList = () => {
      list?.remove();
      list = null;
      grid.inert = bar.inert = false;
      // What was unchecked in the list is unchecked here, too. The tiles stand in the order of the rows.
      grid.querySelectorAll('.lp-sell-tile').forEach((el, i) => mark(shown[i], el));
      count();
      button.focus({ preventScroll: true });
    };
    const openList = () => {
      const chosen = [...picked];
      list = document.createElement('section');
      list.className = `lp-recycle-list${kind === 'interior' ? ' is-room' : ''}`;
      list.setAttribute('aria-label', 'Recycle');
      list.innerHTML = `<header><button type="button" aria-label="Back">${icon('btn_back01')}</button><h2>RECYCLE</h2></header><div></div>`;
      sheet.append(list);
      grid.inert = bar.inert = true;
      list.querySelector('button')!.addEventListener('click', closeList);
      list.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // the host would close the whole screen
        closeList();
      });
      const place = list.querySelector<HTMLElement>('div')!;
      pagedGrid(
        place,
        chosen,
        (r) =>
          `<button class="lp-recycle-row" type="button" data-code="${esc(r.code)}" data-active="true" aria-pressed="true"><i></i><span class="lp-shop-art">${itemArt(r.code, host.game.cdnHost())}</span><span><em>${esc(itemName({ itemCode: r.code }))}</em><strong>${art('/ui_assets/UIImage_hd/common_deco_gem.png')}${r.price.toLocaleString()}</strong></span></button>`,
        toggle,
      );
      void loadItemNames(chosen.map((r) => r.code)).then(() => {
        place.querySelectorAll<HTMLElement>('[data-code]').forEach((el) => (el.querySelector('em')!.textContent = itemName({ itemCode: el.dataset.code! })));
      });
      list.querySelector('button')!.focus({ preventScroll: true });
      count();
    };

    const showGrid = () => {
      const kinds = EDIT_GROUPS[group]?.kinds.map(([id]) => id) ?? [];
      shown = rows.filter((r) => (kind === 'closet' ? inClothes(r.type ?? '', group) : type ? r.type === type : !kinds.length || kinds.includes(r.type ?? '')));
      const flag = kind === 'closet' ? 'common_flag_wearing' : 'common_flag_inuse_interior';
      pagedGrid(
        grid,
        shown,
        (r) =>
          `<button class="lp-sell-tile" type="button" aria-pressed="${picked.has(r)}" data-active="${picked.has(r)}" ${r.inUse ? 'aria-disabled="true"' : ''} aria-label="${esc(r.code)}, ${r.price} Gems"><span class="lp-shop-art">${itemArt(r.code, host.game.cdnHost())}</span>${kind === 'interior' ? `<em data-code="${esc(r.code)}">${esc(itemName({ itemCode: r.code }))}</em>` : ''}${r.inUse ? `<i>${art(`/ui_assets/UIImage_hd/${flag}.png`)}</i>` : ''}</button>`,
        toggle,
      );
      if (kind === 'interior') {
        void loadItemNames(shown.map((r) => r.code)).then(() =>
          grid.querySelectorAll<HTMLElement>('[data-code]').forEach((el) => (el.textContent = itemName({ itemCode: el.dataset.code! }))),
        );
      }
    };
    const showBar = () => {
      const picture = (name: string, on: boolean) => art(`/ui_assets/UIImage_hd/${name === 'fashion_deco_02' && animal ? `fashion_deco_02_deco_anima${on ? '_on' : 'l'}` : `${name}${on ? '_on' : ''}`}.png`);
      const kinds = kind === 'interior' ? EDIT_GROUPS[group].kinds : [];
      const cats = kind === 'closet' ? CLOTHES : EDIT_GROUPS.slice(0, 6).map((g) => [`interior_deco_${g.icon}`, g.label] as const); // pets are not sold here
      bar.innerHTML = kinds.length
        ? `<button class="lp-edit-up" type="button" data-group="0" aria-label="All">${art('/ui_assets/UIImage_hd/common_btn_interior_back_01.png')}</button>${[['', 'All'] as const, ...kinds].map(([id, label]) => `<button type="button" data-type="${id}" aria-pressed="${type === id}">${esc(label)}</button>`).join('')}`
        : cats.map(([name, label], i) => `<button class="lp-edit-cat" type="button" data-group="${i}" aria-pressed="${i === group}" aria-label="${label}">${picture(name, i === group)}</button>`).join('');
    };
    bar.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button');
      if (!b) return;
      if (b.dataset.group) group = Number(b.dataset.group);
      type = b.dataset.type ?? '';
      showBar();
      showGrid();
      grid.scrollTop = 0;
    });
    const read = async () => {
      rows = await load[kind](host.game.aid());
      extra = excess(rows);
      picked.clear();
      count();
      showGrid();
    };
    button.addEventListener('click', guard(async () => {
      if (!list) {
        if (!picked.size) extra.forEach((r) => picked.add(r));
        return openList();
      }
      try {
        await whileBusy(() => sell(kind, [...picked]));
        toast('Recycle \ncomplete.');
      } finally {
        sold(); // also after a failure: the hundreds before it are sold
        host.game.refreshBalances();
        closeList();
        await read();
      }
    }));
    count();
    showBar();
    grid.innerHTML = '<div class="sb-empty">Loading</div>';
    await read();
    animal = kind === 'closet' && rows.some((r) => r.inUse && isAnimalOnly(r.code));
    showBar();
    if (extra.length) showTip(sheet);
  },
});

/** Once, how Organize works (`RecycleOverlapTooltip.plist`, strings 1286 and 1287). */
function showTip(sheet: HTMLElement): void {
  try {
    if (localStorage.getItem(TIP)) return;
    localStorage.setItem(TIP, '1');
  } catch {
    return;
  }
  const tip = document.createElement('button');
  tip.type = 'button';
  tip.className = 'lp-sell-tip';
  tip.innerHTML = `<span>${art('/ui_assets/UIImage_hd/recycle_tooltip_img01.png')}You can select items and recycle them individually.</span><span>If you have more than 1 of any item, all excess items will be automatically selected.${art('/ui_assets/UIImage_hd/recycle_tooltip_img02.png')}</span>`;
  tip.addEventListener('click', () => tip.remove());
  sheet.append(tip);
}
