import { fetchAvatarInfo, fetchClosetItems } from '../../net/avatarApi';
import { api } from '../../net/gameApi';
import { fetchInteriorInventory, fetchUsedByFloor } from '../../net/roomApi';
import { ask, esc, tell } from '../dom';
import { guard } from './garden';
import { pagedGrid, tabs, type Screen } from './host';
import { coin, itemArt } from './shop';

interface Sale {
  code: string;
  seq: string;
  /** What the server pays; 0 for gifts and faces. */
  price: number;
}

/** What is worn or stands in a room is left out: the server refuses the whole sale over one such piece. */
const load = {
  closet: async (aid: string): Promise<Sale[]> => {
    const [all, me] = await Promise.all([fetchClosetItems(), fetchAvatarInfo(aid)]);
    const worn = new Set(me.items.map((i) => i.cd));
    return all.inventoryList.filter((i) => !worn.has(i.itemCode)).map((i) => ({ code: i.itemCode, seq: i.invenSeq, price: i.price }));
  },
  interior: async (): Promise<Sale[]> => {
    const [all, used] = await Promise.all([fetchInteriorInventory(), fetchUsedByFloor()]);
    const placed = new Set(used.flat().map(String));
    return all.filter((i) => !placed.has(i.seq)).map((i) => ({ code: i.cd, seq: i.seq, price: i.price }));
  },
};
/** In hundreds, one after the other [S] `ReqDeleteAndRecyclingSelectItems` 0x2042fb0: the server refuses a longer list whole. */
export async function sell(kind: keyof typeof load, rows: Sale[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 100) {
    await api(kind === 'closet' ? '/v4/inven/recycle/closet/v2' : '/v4/inven/recycle/interior', {
      recycleItems: rows.slice(i, i + 100).map((r) =>
        kind === 'closet' ? { invenSeq: Number(r.seq), itemCode: r.code, count: 1 } : { invenSeq: Number(r.seq), exepectedPrice: r.price, price: r.price },
      ),
    });
  }
}

/** Sells owned things back for Gems. The server refuses what is worn or placed. */
export const sellScreen = (kindFirst: 'closet' | 'interior', sold: () => void): Screen => ({
  title: 'Recycle',
  look: 'lp-theme-navy',
  draw(body, host) {
    body.innerHTML = `
      <div class="sb-subtabs"></div><div class="lp-shop-grid lp-grow"></div>
      <div class="sb-panel-footer lp-recycle-footer"><button class="lp-closet-save" type="button" disabled></button></div>`;
    const grid = body.querySelector<HTMLElement>('.lp-shop-grid')!;
    const button = body.querySelector<HTMLButtonElement>('.sb-panel-footer button')!;
    const picked = new Set<Sale>();
    let kind: keyof typeof load = 'closet';
    let selling = false;
    const sum = () => [...picked].reduce((n, r) => n + r.price, 0).toLocaleString();
    const count = () => {
      button.disabled = selling || picked.size === 0;
      button.innerHTML = `Recycle ${picked.size || ''} ${coin('GEM')}${sum()}`;
    };
    const show = async (id: keyof typeof load) => {
      kind = id;
      picked.clear();
      count();
      grid.innerHTML = '<div class="sb-empty">Loading</div>';
      const rows = await load[id](host.game.aid());
      if (kind !== id) return;
      pagedGrid(
        grid,
        rows,
        (r) =>
          `<button class="lp-shop-tile" type="button" aria-pressed="false" aria-label="${esc(r.code)}, ${r.price} Gems"><span class="lp-shop-art">${itemArt(r.code, host.game.cdnHost())}</span><span class="lp-price">${coin('GEM')}${r.price.toLocaleString()}</span></button>`,
        (r, el) => {
          if (!picked.delete(r)) picked.add(r);
          el.dataset.active = String(picked.has(r));
          el.setAttribute('aria-pressed', String(picked.has(r)));
          count();
        },
      );
    };
    button.addEventListener('click', guard(async () => {
      if (!(await ask(`Recycle ${picked.size} item(s) for ${sum()} Gems?`, 'Recycle'))) return;
      selling = true; // a second tap would send what is already sold
      count();
      try {
        await sell(kind, [...picked]);
        await tell('Recycle \ncomplete.');
      } finally {
        selling = false;
        sold(); // also after a failure: the hundreds before it are sold
        host.game.refreshBalances();
        await show(kind);
      }
    }));
    count();
    tabs(body.querySelector<HTMLElement>('.sb-subtabs')!, kindFirst === 'closet' ? [['closet', 'Fashion'], ['interior', 'Interior']] : [['interior', 'Interior'], ['closet', 'Fashion']], (id) => guard(() => show(id as keyof typeof load))());
  },
});
