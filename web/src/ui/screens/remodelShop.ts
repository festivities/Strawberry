/**
 * 1:1 Remodeling Shop (`RemodelingShop.plist`, `RemodelingShopCell.plist`, `RemodelingShop_popup.plist`).
 * Static-confirmed [S] against `NaRemodelingShopLayer` (`0x1f186bc`, `0x1f18dac`, `0x1f18ab8`, `0x1f18f44`,
 * `0x1f198dc`, `0x1f19a20`, `0x1f1a800`, `0x1f1ac60`, `0x1f19f64`, `0x1f8cee4`, `0x1fbacd8`)
 * and Cherry `internal/economy/remodel.go`.
 */

import { soundEngine } from '../../audio/soundEngine';
import { codeToId, itemAssetBasePath } from '../../avatar/itemcode';
import {
  applyRemodel,
  buyRows,
  priceOf,
  remodelItems,
  roomGroundLevelStatus,
  type ShopRow,
} from '../../net/gameApi';
import { maxFloorNumber } from '../../net/roomApi';
import { clearTileShopCaches } from '../../net/shopCache';
import { art, ask, errorText, esc, tell } from '../dom';
import { bindHScrollStrip, hscrollChromeHtml } from '../hscroll';
import type { Screen } from './host';
import { coin } from './shop';

const UI = '/ui_assets/UIImage_hd/';

export interface RemodelFloorTab {
  readonly code: 'URMEXT' | 'URM2F' | 'URM3F';
  readonly label: '1F' | '2F' | '3F';
  readonly floor: 1 | 2 | 3;
}

export const REMODEL_FLOORS: readonly RemodelFloorTab[] = [
  { code: 'URMEXT', label: '1F', floor: 1 },
  { code: 'URM2F', label: '2F', floor: 2 },
  { code: 'URM3F', label: '3F', floor: 3 },
];

/**
 * Visible floor tabs for `ownMaxGroundLevel` (`NaRemodelingShopLayer::ResetOwnMaxLevelCategory` `0x1f198dc` [S]):
 * tab index `i` is visible iff `i <= ownMaxLevel` (so `LEVEL_1` shows `1F, 2F`; `LEVEL_2` and `LEVEL_3` show `1F, 2F, 3F`).
 */
export function remodelVisibleFloors(ownMaxGroundLevel?: string): readonly RemodelFloorTab[] {
  const maxOwned = maxFloorNumber(ownMaxGroundLevel);
  const count = Math.max(1, Math.min(REMODEL_FLOORS.length, maxOwned + 1));
  return REMODEL_FLOORS.slice(0, count);
}

/**
 * Initial selected floor tab (`NaRemodelingShopLayer::LoadCurrentLevelShop` `0x1f19a20` [S]):
 * opens on the floor the player is currently viewing in My Room, clamped to the visible tabs.
 */
export function remodelInitialFloor(currentFloor: number, ownMaxGroundLevel?: string): RemodelFloorTab {
  const visible = remodelVisibleFloors(ownMaxGroundLevel);
  const clamped = Math.max(1, Math.min(visible.length, Math.floor(currentFloor || 1)));
  return visible[clamped - 1] ?? REMODEL_FLOORS[0];
}

export interface RemodelButtonState {
  label: 'BUY' | 'APPLY';
  disabled: boolean;
  action: 'buy' | 'apply' | 'none';
}

/**
 * Footer button state (`NaRemodelingShopLayer::UpdateBuyButtonState` `0x1f1a800`, `CButtonHandler` `0x1f1ac60` case 83 [S]):
 * - owned & in use (`existInven && inUseYn`): disabled gray `APPLY`
 * - owned & not in use (`existInven && !inUseYn`): active red `APPLY`
 * - not owned (`!existInven`): active red `BUY`
 */
export function remodelButtonState(row: ShopRow | null): RemodelButtonState {
  if (!row) return { label: 'BUY', disabled: true, action: 'none' };
  if (row.existInven) {
    return row.inUseYn
      ? { label: 'APPLY', disabled: true, action: 'none' }
      : { label: 'APPLY', disabled: false, action: 'apply' };
  }
  return { label: 'BUY', disabled: false, action: 'buy' };
}

/** Resolves the numeric `invenSeq` argument for `GET /v4/room/inventory/change/<invenSeq>`. */
export function remodelApplySeq(row: ShopRow): string {
  const explicit = row.invenSeq?.trim();
  if (explicit && explicit !== '0') return explicit;
  const id = codeToId(row.itemCode);
  return id ? String(id) : '';
}

/**
 * Same-origin asset path for remodeling grid art (`dp.png` / `fl_l0_a00.png`).
 * Kept off `--cdn-host` so Cherry's `ServeRemodelFile` aliases synthetic 2F/3F codes (`122399201..122399304`).
 */
export function remodelArtUrl(code: string, file: 'dp.png' | 'fl_l0_a00.png'): string {
  const base = itemAssetBasePath(code);
  return base ? `${base}/${file}` : '';
}

function remodelCellHtml(row: ShopRow, picked: boolean): string {
  const cost = priceOf(row);
  const discounted = cost < row.price;
  const dp = remodelArtUrl(row.itemCode, 'dp.png');
  const statusFlag = row.inUseYn
    ? `<img class="lp-rm-flag" src="${UI}common_flag_inuse_interior.png" alt="In Use" />`
    : row.existInven
      ? `<img class="lp-rm-flag" src="${UI}common_flag_owned_interior.png" alt="Owned" />`
      : '';
  return `
    <button class="lp-shop-tile lp-rm-cell" type="button" data-item="${esc(row.itemCode)}" data-active="${picked}" aria-label="${esc(row.name || row.itemCode)}">
      <span class="lp-shop-art">${art(dp, '', remodelArtUrl(row.itemCode, 'fl_l0_a00.png'))}${statusFlag}</span>
      <b class="lp-tile-name">${esc(row.name)}</b>
      <span class="lp-price ${discounted ? 'is-sale' : ''}">${coin(row.paymentType)}${discounted ? `<s>${row.price.toLocaleString()}</s> ` : ''}${cost.toLocaleString()}</span>
    </button>`;
}

/** 1:1 `RemodelingShop_popup.plist` purchase completion overlay (`ShowPurchaseCompletePopup` `0x1f8cee4` [S]). */
function showRemodelCompletePopup(row: ShopRow, onEditRoom: () => void): Promise<void> {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'lp-popup lp-rm-done';
    dlg.innerHTML = `
      <div class="lp-rm-done-bg">
        <div class="lp-rm-done-art">${art(remodelArtUrl(row.itemCode, 'dp.png'), '', remodelArtUrl(row.itemCode, 'fl_l0_a00.png'))}</div>
        <h3 class="lp-rm-done-title">Purchased</h3>
        <p class="lp-rm-done-body">Great choice! With all that new space,\nyou're on your way to the perfect room!</p>
        <button class="lp-rm-done-edit" type="button">EDIT ROOM</button>
      </div>`;
    document.body.append(dlg);
    dlg.showModal();
    let settled = false;
    const close = (goEdit: boolean) => {
      if (settled) return;
      settled = true;
      soundEngine.playSfx(goEdit ? 'click' : 'delete');
      if (dlg.open) dlg.close();
      dlg.remove();
      if (goEdit) onEditRoom();
      resolve();
    };
    dlg.querySelector('.lp-rm-done-edit')!.addEventListener('click', (e) => {
      e.stopPropagation();
      close(true);
    });
    dlg.addEventListener('click', () => close(false));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(false);
    });
  });
}

export interface RemodelShopDeps {
  loadItems?: (kind: string) => Promise<ShopRow[]>;
  loadStatus?: (aid: string) => Promise<{ ownMaxGroundLevel: string }>;
  apply?: (invenSeq: string) => Promise<boolean>;
  buy?: (rows: ShopRow[]) => Promise<void>;
  confirm?: (text: string, ok?: string, cancel?: string | null, picture?: string) => Promise<boolean>;
  notify?: (text: string) => Promise<void>;
  showPurchased?: (row: ShopRow, onEditRoom: () => void) => Promise<void>;
}

/** 1:1 `RemodelingShop.plist` screen supporting 1F/2F/3F selection, room preview, applying owned sizes, and buying new sizes/floors. */
export function createRemodelShop(deps: RemodelShopDeps = {}): Screen {
  const loadItems = deps.loadItems ?? remodelItems;
  const loadStatus = deps.loadStatus ?? roomGroundLevelStatus;
  const doApply = deps.apply ?? applyRemodel;
  const doBuy = deps.buy ?? ((rows) => buyRows('interior', rows));
  const confirm = deps.confirm ?? ask;
  const notify = deps.notify ?? ((text: string) => tell(text));
  const showPurchased = deps.showPurchased ?? showRemodelCompletePopup;

  return {
    title: 'Remodel',
    look: 'lp-theme-navy lp-rm-shop',
    async draw(body, host) {
      body.innerHTML = `
        <div class="lp-rm-stage">
          <div class="lp-rm-preview"></div>
          <p class="lp-rm-caption"></p>
        </div>
        <div class="lp-rm-tabs" role="tablist" aria-label="Room floor"></div>
        <div class="lp-rm-strip-wrap">
          <div class="lp-rm-strip"></div>
          ${hscrollChromeHtml('Scroll room sizes')}
        </div>
        <footer class="lp-int-footer">
          <button class="lp-int-buy lp-rm-action" type="button" disabled>BUY</button>
        </footer>`;

      const previewEl = body.querySelector<HTMLElement>('.lp-rm-preview')!;
      const captionEl = body.querySelector<HTMLElement>('.lp-rm-caption')!;
      const tabsEl = body.querySelector<HTMLElement>('.lp-rm-tabs')!;
      const stripWrap = body.querySelector<HTMLElement>('.lp-rm-strip-wrap')!;
      const stripEl = body.querySelector<HTMLElement>('.lp-rm-strip')!;
      const actionBtn = body.querySelector<HTMLButtonElement>('.lp-rm-action')!;
      const syncHScroll = bindHScrollStrip(stripWrap, stripEl);

      let ownMaxLevel = 'LEVEL_2';
      const aid = host.game.aid();
      if (aid) {
        const status = await loadStatus(aid).catch(() => ({ ownMaxGroundLevel: 'LEVEL_2' }));
        if (status?.ownMaxGroundLevel) ownMaxLevel = status.ownMaxGroundLevel;
      }

      let activeTab = remodelInitialFloor(host.game.roomFloor?.() ?? 1, ownMaxLevel);
      let rows: ShopRow[] = [];
      let selected: ShopRow | null = null;
      let busy = false;
      let turn = 0;

      const syncActionBtn = () => {
        const st = remodelButtonState(selected);
        actionBtn.textContent = st.label;
        actionBtn.disabled = busy || st.disabled;
        actionBtn.dataset.action = st.action;
      };

      const selectRow = (row: ShopRow | null) => {
        selected = row;
        stripEl.querySelectorAll<HTMLElement>('.lp-rm-cell').forEach((el) => {
          el.dataset.active = String(Boolean(row && el.dataset.item === row.itemCode));
        });
        if (!row) {
          previewEl.innerHTML = '';
          captionEl.textContent = '';
        } else {
          previewEl.innerHTML = art(
            remodelArtUrl(row.itemCode, 'fl_l0_a00.png'),
            'lp-rm-sprite',
            remodelArtUrl(row.itemCode, 'dp.png'),
          );
          captionEl.textContent = row.name || row.itemCode;
        }
        syncActionBtn();
      };

      const renderTabs = () => {
        const visible = remodelVisibleFloors(ownMaxLevel);
        tabsEl.innerHTML = visible
          .map(
            (t) =>
              `<button class="lp-rm-tab" type="button" role="tab" data-tab="${t.code}" data-active="${t.code === activeTab.code}" aria-selected="${t.code === activeTab.code}">${t.label}</button>`,
          )
          .join('');
        tabsEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const next = visible.find((t) => t.code === btn.dataset.tab);
            if (!next || next.code === activeTab.code) return;
            activeTab = next;
            renderTabs();
            void loadFloor(next);
          });
        });
      };

      const loadFloor = async (tab: RemodelFloorTab, wantCode = '') => {
        const mine = ++turn;
        stripEl.innerHTML = '<div class="sb-empty">Loading</div>';
        syncHScroll();
        try {
          const list = await loadItems(tab.code);
          if (mine !== turn) return;
          rows = list;
          const initial =
            (wantCode ? rows.find((r) => r.itemCode === wantCode) : null) ??
            rows.find((r) => r.inUseYn) ??
            rows[0] ??
            null;
          stripEl.innerHTML = rows.length
            ? rows.map((r) => remodelCellHtml(r, r.itemCode === initial?.itemCode)).join('')
            : '<div class="sb-empty">Empty</div>';
          stripEl.querySelectorAll<HTMLElement>('.lp-rm-cell').forEach((el, i) => {
            el.addEventListener('click', () => selectRow(rows[i] ?? null));
          });
          selectRow(initial);
          stripEl.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView?.({
            inline: 'nearest',
            block: 'nearest',
          });
          syncHScroll();
        } catch (err) {
          if (mine === turn) {
            rows = [];
            selectRow(null);
            stripEl.innerHTML = `<div class="sb-empty">${esc(errorText(err))}</div>`;
            syncHScroll();
          }
        }
      };

      actionBtn.addEventListener('click', async () => {
        if (busy || !selected) return;
        const st = remodelButtonState(selected);
        if (st.action === 'none') return;
        if (host.game.inRoomParty?.()) {
          await notify("You can't buy remodeling items during a room party.");
          return;
        }
        const target = selected;
        const floor = activeTab.floor;

        if (st.action === 'apply') {
          if (
            !(await confirm(
              'Apply changes to your room now?\nAfter changing this, rearrange your interior items to fit your new room size.',
              'YES',
              'NO',
            ))
          ) {
            return;
          }
          const seq = remodelApplySeq(target);
          if (!seq) {
            await notify('Network Error. Please try again later.');
            return;
          }
          busy = true;
          syncActionBtn();
          let ok = false;
          try {
            ok = await doApply(seq);
          } catch (err) {
            busy = false;
            syncActionBtn();
            await notify(errorText(err));
            return;
          }
          busy = false;
          if (!ok) {
            syncActionBtn();
            await notify('Network Error. Please try again later.');
            return;
          }
          host.game.reloadOwnRoom?.(floor);
          await loadFloor(activeTab, target.itemCode);
          if (await confirm('Your room has been resized!\nGo to the Room Deco screen now?', 'YES', 'NO')) {
            host.close();
            host.game.openRoomEdit?.(floor);
          }
          return;
        }

        // Purchase flow (`NaRemodelingShopLayer::IsPurchaseStatusCheck` 0x1f18ab8 -> `SendPurchaseSelectedItem` 0x1f19dcc [S])
        const cost = priceOf(target);
        const unit = target.paymentType === 'CASH' ? 'Cash' : 'gems';
        const pic = art(remodelArtUrl(target.itemCode, 'dp.png'), '', remodelArtUrl(target.itemCode, 'fl_l0_a00.png'));
        const prompt = `${target.name || target.itemCode} (${cost.toLocaleString()} ${unit})\nIf you press the Buy button, it will be purchased immediately and you can use it right away. You cannot cancel after the purchase.`;
        if (!(await confirm(prompt, 'BUY', 'CANCEL', pic))) return;

        busy = true;
        syncActionBtn();
        try {
          await doBuy([target]);
        } catch (err) {
          busy = false;
          syncActionBtn();
          await notify(errorText(err));
          return;
        }
        busy = false;
        clearTileShopCaches();
        soundEngine.playClipSound(78);
        host.game.refreshBalances();
        if (aid) {
          const nextStatus = await loadStatus(aid).catch(() => null);
          if (nextStatus?.ownMaxGroundLevel) {
            ownMaxLevel = nextStatus.ownMaxGroundLevel;
            renderTabs();
          }
        }
        host.game.reloadOwnRoom?.(floor);
        await loadFloor(activeTab, target.itemCode);
        await showPurchased(target, () => {
          host.close();
          host.game.openRoomEdit?.(floor);
        });
      });

      renderTabs();
      await loadFloor(activeTab);
    },
  };
}

export const remodelShop: Screen = createRemodelShop();
