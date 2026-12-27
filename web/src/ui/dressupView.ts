/**
 * Phase 1 Authentic LINE PLAY Studio UI (Closet_Experience.plist visual structure):
 *   - Avatar Creation (Female / Male / Animal, 17 skin tones, preset sets, parts, nickname)
 *   - Closet & Dress Up (real fashion_deco_01..08 icons, coral-red checkmark tiles, PUT /v4/avatar/save/v2)
 *   - Styling Slots (list, apply, save named outfit, delete)
 *   - Face Shop (skin tones + face parts preview & purchase)
 *   - Colorant / Dye (Dye Shop, Dye Inventory, live two-tone dye preview & apply)
 */

import { soundEngine } from '../audio/soundEngine';
import type { AvatarAppearance, AvatarRenderItem } from '../avatar/avatarRenderer';
import { HUMAN_SKIN_COLORS, type DyeTone } from '../avatar/colors';
import { itemAssetBasePath, itemSlot } from '../avatar/itemcode';
import {
  applyDyeItem,
  buyDyeItem,
  completeAvatarCreation,
  createAvatar,
  deleteStyleSlot,
  fetchAvatarInfo,
  fetchClosetItems,
  fetchCoinBalance,
  fetchCreationCatalog,
  fetchDyeBaseItems,
  fetchDyeInventory,
  fetchDyePalette,
  fetchDyeShop,
  fetchFaceShop,
  fetchStyleSlots,
  purchaseFaceShop,
  saveAvatarOutfit,
  saveStyleSlot,
  type AvatarInfo,
  type ClosetInventoryItem,
  type CreationCatalogResponse,
  type CreationSetItem,
  type DyeBaseItem,
  type DyeShopItem,
  type FaceShopData,
  type StyleSlotListResponse,
} from '../net/avatarApi';
import { resolveAssetUrl } from '../net/urls';

export type StudioMode = 'create' | 'closet' | 'slots' | 'faceshop' | 'dye';

export interface DressupCallbacks {
  cdnHost: () => string;
  onAppearanceChange: (appearance: AvatarAppearance) => void;
  onBalanceChange: (gems: number) => void;
  onAvatarCreated: (aid: string, name: string) => void;
}

const SLOT_LABELS: Record<string, string> = {
  ALL: 'All',
  HA: 'Hair',
  HE: 'Head',
  FA: 'Skin',
  EY: 'Eyes',
  EB: 'Brows',
  NO: 'Nose',
  MO: 'Mouth',
  EA: 'Ears',
  TL: 'Tail',
  TO: 'Tops',
  ON: 'Dress',
  PA: 'Bottoms',
  SH: 'Shoes',
  AH: 'Hat',
  AE: 'Acc',
  FE: 'Face',
};

// Authentic LINE PLAY Closet category icons (assets/en/UIResource/UIImage_hd/fashion_deco_*.png)
const SLOT_ICONS: Record<string, { off: string; on: string }> = {
  ALL: { off: 'fashion_deco_01.png', on: 'fashion_deco_01_on.png' },
  HA: { off: 'fashion_deco_02.png', on: 'fashion_deco_02_on.png' },
  HE: { off: 'fashion_deco_02.png', on: 'fashion_deco_02_on.png' },
  FA: { off: 'fashion_deco_02_deco_animal.png', on: 'fashion_deco_02_deco_anima_on.png' },
  ON: { off: 'fashion_deco_03.png', on: 'fashion_deco_03_on.png' },
  TO: { off: 'fashion_deco_04.png', on: 'fashion_deco_04_on.png' },
  PA: { off: 'fashion_deco_05.png', on: 'fashion_deco_05_on.png' },
  SH: { off: 'fashion_deco_06.png', on: 'fashion_deco_06_on.png' },
  AH: { off: 'fashion_deco_07.png', on: 'fashion_deco_07_on.png' },
  AE: { off: 'fashion_deco_08.png', on: 'fashion_deco_08_on.png' },
  FE: { off: 'fashion_deco_08.png', on: 'fashion_deco_08_on.png' },
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function skinNumber(s: string | undefined): number {
  const n = parseInt(s ?? '1', 10);
  return Number.isFinite(n) ? Math.max(0, Math.min(HUMAN_SKIN_COLORS.length - 1, n)) : 1;
}

function formatSkinCode(index: number): string {
  return `SKN${String(index).padStart(3, '0')}`;
}

export class DressupController {
  private readonly cb: DressupCallbacks;
  private container: HTMLElement | null = null;

  mode: StudioMode = 'closet';
  facingRight = false;
  animation: 'idle' | 'walk' = 'idle';
  busy = false;
  notice: { kind: 'ok' | 'err'; text: string } | null = null;

  aid = '0';
  avatar: AvatarInfo | null = null;
  gems = 0;

  // Creation state
  creationCatalog: CreationCatalogResponse | null = null;
  createSex: 'F' | 'M' | 'A' = 'F';
  createSkin = 0;
  createName = '';
  createSelected: string[] = [];
  createTab = 'SET';

  // Closet & Styling state
  closetItems: ClosetInventoryItem[] = [];
  closetFilter = 'ALL';
  equippedCodes: string[] = [];
  itemDyes = new Map<string, DyeTone[]>();
  styleSlots: StyleSlotListResponse | null = null;
  newSlotName = '';

  // Face Shop state
  faceShop: FaceShopData | null = null;
  faceShopTab = '';
  facePreviewSkin = 0;
  facePreviewParts = new Map<string, string>();

  // Dye state
  dyeShop: DyeShopItem[] = [];
  dyeInven: DyeShopItem[] = [];
  dyeBaseItems: DyeBaseItem[] = [];
  dyePalette: string[] = [];
  selectedDyeNo: number | null = null;
  selectedBaseSeq: string | null = null;
  dyeLayers: [boolean, boolean] = [true, false];
  dyeCustomColor = '#FF4E6F';
  dyeTransparency = 0;

  constructor(cb: DressupCallbacks) {
    this.cb = cb;
  }

  mount(container: HTMLElement, aid: string): void {
    this.container = container;
    this.aid = aid;
    this.notice = null;
    if (!aid || aid === '0') {
      this.mode = 'create';
      void this.loadCreation();
    } else {
      if (this.mode === 'create') {
        this.mode = 'closet';
      }
      void this.loadClosetAndAvatar();
    }
    this.render();
  }

  unmount(): void {
    this.container = null;
  }

  toggleFacing(): void {
    this.facingRight = !this.facingRight;
    this.emitAppearance();
    this.render();
  }

  toggleAnimation(): void {
    this.animation = this.animation === 'idle' ? 'walk' : 'idle';
    this.emitAppearance();
    this.render();
  }

  private emitAppearance(): void {
    if (this.mode === 'create') {
      this.cb.onAppearanceChange({
        animal: this.createSex === 'A',
        skin: this.createSkin,
        items: this.createSelected.map((code) => ({ code })),
        facingRight: this.facingRight,
        animation: this.animation,
      });
      return;
    }

    const animal = (this.avatar?.gender ?? 'FEMALE').toUpperCase() === 'ANIMAL';
    const skin = this.mode === 'faceshop' ? this.facePreviewSkin : skinNumber(this.avatar?.skin);

    let codes = [...this.equippedCodes];
    if (this.mode === 'faceshop' && this.facePreviewParts.size > 0) {
      const bySlot = new Map<string, string>();
      for (const c of codes) bySlot.set(itemSlot(c), c);
      for (const [slot, code] of this.facePreviewParts) {
        bySlot.set(slot, code);
      }
      codes = Array.from(bySlot.values());
    }

    const items: AvatarRenderItem[] = codes.map((code) => {
      let dyes = this.itemDyes.get(code);
      if (this.mode === 'dye' && this.selectedBaseSeq) {
        const base = this.dyeBaseItems.find((b) => b.invenSeq === this.selectedBaseSeq);
        if (base && base.itemCode === code) {
          const cur: DyeTone[] = [
            dyes?.[0] ? { ...dyes[0] } : { colorCode: '', transparency: 0 },
            dyes?.[1] ? { ...dyes[1] } : { colorCode: '', transparency: 0 },
          ];
          const dyeObj =
            this.dyeInven.find((d) => d.itemNo === this.selectedDyeNo) ??
            this.dyeShop.find((d) => d.itemNo === this.selectedDyeNo);
          const previewHex =
            dyeObj?.dyeItemType === 'CUSTOM'
              ? this.dyeCustomColor
              : dyeObj?.dyeItemColorList?.[0]?.colorCode ?? this.dyeCustomColor;
          if (this.dyeLayers[0]) cur[0] = { colorCode: previewHex, transparency: this.dyeTransparency };
          if (this.dyeLayers[1]) cur[1] = { colorCode: previewHex, transparency: this.dyeTransparency };
          dyes = cur;
        }
      }
      return { code, dyes };
    });

    this.cb.onAppearanceChange({
      animal,
      skin,
      items,
      facingRight: this.facingRight,
      animation: this.animation,
    });
  }

  private async loadCreation(): Promise<void> {
    this.busy = true;
    this.render();
    try {
      this.creationCatalog = await fetchCreationCatalog();
      this.applyCreationSex(this.createSex);
    } catch (err) {
      this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to load creation catalog' };
    } finally {
      this.busy = false;
      this.emitAppearance();
      this.render();
    }
  }

  private applyCreationSex(sex: 'F' | 'M' | 'A'): void {
    this.createSex = sex;
    this.createTab = 'SET';
    const cat = this.creationCatalog?.[sex];
    const firstSet = cat?.SET?.items?.[0];
    this.createSelected = firstSet ? [...firstSet.elementCodes] : [];
    this.emitAppearance();
  }

  private async loadClosetAndAvatar(): Promise<void> {
    this.busy = true;
    this.render();
    try {
      const [av, closet, gemBalance] = await Promise.all([
        fetchAvatarInfo(this.aid),
        fetchClosetItems(),
        fetchCoinBalance('GEM').catch(() => 0),
      ]);
      this.avatar = av;
      this.closetItems = closet.inventoryList ?? [];
      this.gems = gemBalance;
      this.cb.onBalanceChange(gemBalance);

      this.equippedCodes = (av.items ?? []).map((i) => i.cd);
      this.itemDyes.clear();
      for (const it of this.closetItems) {
        if (it.colorAndTransparencies && it.colorAndTransparencies.length > 0) {
          this.itemDyes.set(it.itemCode, it.colorAndTransparencies);
        }
      }
      for (const it of av.items ?? []) {
        if (it.colorAndTransparencies && it.colorAndTransparencies.length > 0) {
          this.itemDyes.set(it.cd, it.colorAndTransparencies);
        }
      }
      this.facePreviewSkin = skinNumber(av.skin);
      this.emitAppearance();
    } catch (err) {
      this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to load closet' };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async switchStudioTab(next: StudioMode): Promise<void> {
    this.mode = next;
    this.notice = null;
    if (next === 'slots' && !this.styleSlots) {
      this.busy = true;
      this.render();
      try {
        this.styleSlots = await fetchStyleSlots();
      } catch (err) {
        this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to load styling slots' };
      } finally {
        this.busy = false;
      }
    } else if (next === 'faceshop' && !this.faceShop) {
      this.busy = true;
      this.render();
      try {
        this.faceShop = await fetchFaceShop();
        this.facePreviewSkin = skinNumber(this.avatar?.skin);
        this.facePreviewParts.clear();
        const keys = this.getFaceShopCategoryKeys();
        this.faceShopTab = keys[0] ?? '';
      } catch (err) {
        this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to load Face Shop' };
      } finally {
        this.busy = false;
      }
    } else if (next === 'dye') {
      this.busy = true;
      this.render();
      try {
        const [shop, inv, pal, base] = await Promise.all([
          fetchDyeShop(),
          fetchDyeInventory(),
          fetchDyePalette(),
          fetchDyeBaseItems(),
        ]);
        this.dyeShop = shop.list?.ALL ?? [];
        this.dyeInven = inv.ALL ?? [];
        this.dyePalette = pal ?? [];
        this.dyeBaseItems = base.ALL ?? [];
        if (!this.selectedBaseSeq && this.dyeBaseItems.length > 0) {
          this.selectedBaseSeq = this.dyeBaseItems[0].invenSeq;
        }
        if (this.selectedDyeNo === null && this.dyeInven.length > 0) {
          this.selectedDyeNo = this.dyeInven[0].itemNo;
        }
      } catch (err) {
        this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to load Colorant' };
      } finally {
        this.busy = false;
      }
    }
    this.emitAppearance();
    this.render();
  }

  private getFaceShopCategoryKeys(): string[] {
    if (!this.faceShop) return [];
    const p = this.faceShop.avatarType || 'F';
    const order =
      p === 'A'
        ? ['AFACE', 'AEYE', 'ANOSE', 'AMOUTH', 'AEAR', 'ATAIL']
        : [`${p}FACE`, `${p}BROW`, `${p}EYE`, `${p}NOSE`, `${p}MOUTH`];
    return order.filter((k) => {
      const cat = this.faceShop?.[k] as { items?: Array<{ cd: string }> } | undefined;
      return Array.isArray(cat?.items) && cat.items.length > 0;
    });
  }

  private equipOrToggleCode(code: string, list: string[]): string[] {
    const slot = itemSlot(code);
    const idx = list.indexOf(code);
    if (idx >= 0) {
      if (slot === 'AH' || slot === 'AE' || slot === 'FE' || slot === 'ON') {
        const next = [...list];
        next.splice(idx, 1);
        return next;
      }
      return list;
    }
    const next = list.filter((c) => {
      const s = itemSlot(c);
      if (s === slot) return false;
      if (slot === 'ON' && (s === 'TO' || s === 'PA')) return false;
      if ((slot === 'TO' || slot === 'PA') && s === 'ON') return false;
      return true;
    });
    next.push(code);
    return next;
  }

  private dpUrl(code: string): string {
    const base = itemAssetBasePath(code);
    if (!base) return '';
    return resolveAssetUrl(`${base}/dp.png`, this.cb.cdnHost());
  }

  private renderItemTile(code: string, active: boolean, extraTag = ''): string {
    const url = this.dpUrl(code);
    const slot = itemSlot(code);
    return `
      <button class="sb-item-tile" data-code="${esc(code)}" data-active="${active}">
        <span class="sb-item-check" aria-hidden="true">✓</span>
        <span class="sb-item-thumb">
          ${
            url
              ? `<img src="${esc(url)}" alt="${esc(code)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />`
              : ''
          }
          <span class="sb-item-fallback" ${url ? 'style="display:none"' : ''}>${esc(SLOT_LABELS[slot] ?? slot)}</span>
        </span>
        <span class="sb-item-code">${esc(code)}</span>
        ${extraTag ? `<span class="sb-item-badge">${esc(extraTag)}</span>` : ''}
      </button>
    `;
  }

  private renderSkinSwatches(selected: number, attrPrefix: string): string {
    return `
      <div class="sb-skin-row">
        ${HUMAN_SKIN_COLORS.map(([r, g, b], idx) => {
          return `<button class="sb-swatch" ${attrPrefix}="${idx}" data-active="${idx === selected}" style="background:rgb(${r},${g},${b})" title="Skin ${idx}"></button>`;
        }).join('')}
      </div>
    `;
  }

  render(): void {
    if (!this.container) return;

    const noticeHtml = this.notice
      ? `<div class="sb-notice" data-kind="${this.notice.kind}">${esc(this.notice.text)}</div>`
      : '';

    if (this.mode === 'create') {
      this.renderCreation(noticeHtml);
      return;
    }

    const modeTabs: Array<{ id: StudioMode; label: string }> = [
      { id: 'closet', label: 'Closet' },
      { id: 'slots', label: 'Slots' },
      { id: 'faceshop', label: 'Face Shop' },
      { id: 'dye', label: 'Colorant' },
    ];

    let bodyHtml = '';
    let footerHtml = '';
    if (this.mode === 'closet') {
      bodyHtml = this.renderClosetBody();
      footerHtml = `
        <div class="sb-panel-footer">
          <button id="sb-btn-save-outfit" class="lp-btn lp-btn-green" ${this.busy ? 'disabled' : ''}>
            ${this.busy ? 'Saving…' : `Save Outfit (${this.equippedCodes.length})`}
          </button>
        </div>`;
    } else if (this.mode === 'slots') {
      bodyHtml = this.renderSlotsBody();
    } else if (this.mode === 'faceshop') {
      bodyHtml = this.renderFaceShopBody();
      footerHtml = `
        <div class="sb-panel-footer">
          <button id="sb-btn-fs-buy" class="lp-btn lp-btn-coral" ${this.busy ? 'disabled' : ''}>
            Purchase Face Changes
          </button>
        </div>`;
    } else if (this.mode === 'dye') {
      bodyHtml = this.renderDyeBody();
    }

    this.container.innerHTML = `
      <div class="sb-studio-layout">
        <div class="sb-stage-hud">
          <div></div>
          <div class="sb-stage-controls">
            <button id="sb-ctrl-flip" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Turn</button>
            <button id="sb-ctrl-anim" class="lp-btn lp-btn-white lp-btn-sm" type="button">${this.animation === 'idle' ? 'Walk' : 'Idle'}</button>
          </div>
        </div>
        <aside class="sb-studio-panel">
          <div class="sb-panel-top">
            <div class="sb-subtabs">
              ${modeTabs
                .map(
                  (t) =>
                    `<button class="sb-subtab" data-studio-tab="${t.id}" data-active="${this.mode === t.id}">${t.label}</button>`,
                )
                .join('')}
            </div>
          </div>
          ${noticeHtml}
          <div class="sb-studio-scroll">${bodyHtml}</div>
          ${footerHtml}
        </aside>
      </div>
    `;

    this.bindStageControls();
    this.container.querySelectorAll<HTMLButtonElement>('[data-studio-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.studioTab as StudioMode | undefined;
        if (next && next !== this.mode) void this.switchStudioTab(next);
      });
    });

    if (this.mode === 'closet') this.bindClosetEvents();
    else if (this.mode === 'slots') this.bindSlotsEvents();
    else if (this.mode === 'faceshop') this.bindFaceShopEvents();
    else if (this.mode === 'dye') this.bindDyeEvents();
  }

  private renderCreation(noticeHtml: string): void {
    if (!this.container) return;
    const cat = this.creationCatalog?.[this.createSex];
    const sets: CreationSetItem[] = cat?.SET?.items ?? [];
    const prefix = this.createSex;
    const catTabs =
      this.createSex === 'A'
        ? ['SET', 'AEYE', 'AFACE', 'AMOUTH', 'AEAR', 'ANOSE', 'ATAIL', 'DRESS']
        : ['SET', `${prefix}EYE`, `${prefix}BROW`, `${prefix}NOSE`, `${prefix}MOUTH`, `${prefix}FHAIR`, `${prefix}ETC`, 'DRESS'];

    let gridHtml = '';
    if (this.createTab === 'SET') {
      gridHtml = sets
        .map(
          (s, idx) => `
          <button class="sb-set-btn" data-set-idx="${idx}">
            <span class="sb-set-name">${esc(s.name)}</span>
            <span class="sb-set-count">${s.elementCodes.length} parts</span>
          </button>`,
        )
        .join('');
    } else if (this.createTab === 'DRESS') {
      const list = cat?.DRESS ?? [];
      gridHtml = list.map((it) => this.renderItemTile(it.cd, this.createSelected.includes(it.cd))).join('');
    } else {
      const group = cat?.[this.createTab] as { items?: Array<{ cd: string }> } | undefined;
      const list = group?.items ?? [];
      gridHtml = list.map((it) => this.renderItemTile(it.cd, this.createSelected.includes(it.cd))).join('');
    }

    this.container.innerHTML = `
      <div class="sb-studio-layout">
        <div class="sb-stage-hud">
          <div></div>
          <div class="sb-stage-controls">
            <button id="sb-ctrl-flip" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Turn</button>
            <button id="sb-ctrl-anim" class="lp-btn lp-btn-white lp-btn-sm" type="button">${this.animation === 'idle' ? 'Walk' : 'Idle'}</button>
          </div>
        </div>
        <aside class="sb-studio-panel">
          <div class="sb-panel-top">
            <div class="sb-create-header">
              <h2>Create Avatar</h2>
              <div class="sb-sex-row">
                <button class="lp-btn lp-btn-sm ${this.createSex === 'F' ? 'lp-btn-coral' : 'lp-btn-white'}" data-sex="F">Female</button>
                <button class="lp-btn lp-btn-sm ${this.createSex === 'M' ? 'lp-btn-blue' : 'lp-btn-white'}" data-sex="M">Male</button>
                <button class="lp-btn lp-btn-sm ${this.createSex === 'A' ? 'lp-btn-green' : 'lp-btn-white'}" data-sex="A">Animal</button>
              </div>
            </div>
          </div>
          ${noticeHtml}
          <div class="sb-studio-scroll">
            <div class="sb-field">
              <label for="sb-create-name">Avatar Name</label>
              <input id="sb-create-name" class="sb-input" type="text" maxlength="20" value="${esc(this.createName)}" placeholder="Enter your avatar name…" />
            </div>
            ${
              this.createSex !== 'A'
                ? `<div class="sb-field"><label>Skin Tone</label>${this.renderSkinSwatches(this.createSkin, 'data-create-skin')}</div>`
                : ''
            }
            <div class="sb-cat-strip">
              ${catTabs
                .map(
                  (t) =>
                    `<button class="sb-cat-btn" data-create-tab="${esc(t)}" data-active="${this.createTab === t}">${esc(t.replace(/^[MFA]/, ''))}</button>`,
                )
                .join('')}
            </div>
            <div class="${this.createTab === 'SET' ? 'sb-set-grid' : 'sb-item-grid'}">
              ${gridHtml || '<p class="sb-empty">Loading catalog…</p>'}
            </div>
          </div>
          <div class="sb-panel-footer">
            <button id="sb-btn-create-submit" class="lp-btn lp-btn-green" ${this.busy ? 'disabled' : ''}>
              ${this.busy ? 'Creating…' : 'Start with this Avatar'}
            </button>
          </div>
        </aside>
      </div>
    `;

    this.bindStageControls();
    const nameEl = this.container.querySelector<HTMLInputElement>('#sb-create-name');
    nameEl?.addEventListener('input', () => {
      this.createName = nameEl.value;
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-sex]').forEach((b) => {
      b.addEventListener('click', () => {
        const sex = b.dataset.sex as 'F' | 'M' | 'A';
        this.applyCreationSex(sex);
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-create-skin]').forEach((b) => {
      b.addEventListener('click', () => {
        this.createSkin = Number(b.dataset.createSkin ?? 0);
        this.emitAppearance();
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-create-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this.createTab = b.dataset.createTab ?? 'SET';
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-set-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.setIdx ?? 0);
        const set = sets[idx];
        if (set) {
          this.createSelected = [...set.elementCodes];
          this.emitAppearance();
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) => {
      b.addEventListener('click', () => {
        const code = b.dataset.code;
        if (!code) return;
        this.createSelected = this.equipOrToggleCode(code, this.createSelected);
        this.emitAppearance();
        this.render();
      });
    });
    this.container.querySelector('#sb-btn-create-submit')?.addEventListener('click', () => {
      void this.submitCreation();
    });
  }

  private async submitCreation(): Promise<void> {
    const name = this.createName.trim();
    if (name.length < 2) {
      this.notice = { kind: 'err', text: 'Please enter a nickname (at least 2 characters).' };
      this.render();
      return;
    }
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const created = await createAvatar({
        name,
        avatarType: this.createSex,
        nationCode: 'US',
        skinColor: String(this.createSkin).padStart(3, '0'),
        itemCodes: this.createSelected,
      });
      await completeAvatarCreation().catch(() => undefined);
      this.aid = created.avatarId;
      this.mode = 'closet';
      this.cb.onAvatarCreated(created.avatarId, created.name);
      await this.loadClosetAndAvatar();
      this.notice = { kind: 'ok', text: `Welcome, ${created.name}!` };
    } catch (err) {
      this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Avatar creation failed' };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private renderClosetBody(): string {
    const slotsPresent = new Set<string>(['ALL']);
    for (const it of this.closetItems) {
      const s = itemSlot(it.itemCode);
      if (s) slotsPresent.add(s);
    }
    const filtered =
      this.closetFilter === 'ALL'
        ? this.closetItems
        : this.closetItems.filter((it) => itemSlot(it.itemCode) === this.closetFilter);

    return `
      <div class="sb-cat-strip">
        ${Array.from(slotsPresent)
          .map((s) => {
            const active = this.closetFilter === s;
            const iconDef = SLOT_ICONS[s];
            const iconHtml = iconDef
              ? `<img src="/ui_assets/UIImage_hd/${active ? iconDef.on : iconDef.off}" alt="" onerror="this.style.display='none'" />`
              : '';
            return `<button class="sb-cat-btn" data-closet-filter="${esc(s)}" data-active="${active}">${iconHtml}<span>${esc(SLOT_LABELS[s] ?? s)}</span></button>`;
          })
          .join('')}
      </div>
      <div class="sb-item-grid">
        ${
          filtered.length > 0
            ? filtered
                .map((it) =>
                  this.renderItemTile(
                    it.itemCode,
                    this.equippedCodes.includes(it.itemCode),
                    it.dyeType > 0 ? 'Dyed' : '',
                  ),
                )
                .join('')
            : '<p class="sb-empty">No items in this category yet.</p>'
        }
      </div>
    `;
  }

  private bindClosetEvents(): void {
    if (!this.container) return;
    this.container.querySelectorAll<HTMLButtonElement>('[data-closet-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        this.closetFilter = b.dataset.closetFilter ?? 'ALL';
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) => {
      b.addEventListener('click', () => {
        const code = b.dataset.code;
        if (!code) return;
        this.equippedCodes = this.equipOrToggleCode(code, this.equippedCodes);
        this.emitAppearance();
        this.render();
      });
    });
    this.container.querySelector('#sb-btn-save-outfit')?.addEventListener('click', () => {
      void this.handleSaveOutfit();
    });
  }

  private async handleSaveOutfit(): Promise<void> {
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const seqByCode = new Map(this.closetItems.map((it) => [it.itemCode, parseInt(it.invenSeq, 10)]));
      const payload = this.equippedCodes.map((itemCode) => {
        const seq = seqByCode.get(itemCode);
        return Number.isFinite(seq) ? { itemCode, invenSeq: seq } : { itemCode };
      });
      const updated = await saveAvatarOutfit(payload);
      soundEngine.playSfx('save');
      this.avatar = updated;
      this.equippedCodes = (updated.items ?? []).map((i) => i.cd);
      this.notice = { kind: 'ok', text: 'Outfit saved!' };
      this.emitAppearance();
    } catch (err) {
      this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to save outfit' };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private renderSlotsBody(): string {
    const data = this.styleSlots;
    const rows = data?.styleSlotResponses ?? [];
    return `
      <p class="sb-hint">Saved Outfits: ${data?.usedSlotCount ?? 0} / ${data?.totalSlotCount ?? 0}</p>
      <div class="sb-inline-form">
        <input id="sb-slot-name" class="sb-input" type="text" maxlength="40" value="${esc(this.newSlotName)}" placeholder="Style name…" />
        <button id="sb-btn-save-slot" class="lp-btn lp-btn-green lp-btn-sm" ${this.busy ? 'disabled' : ''}>Save</button>
      </div>
      <div class="sb-slot-list">
        ${
          rows.length > 0
            ? rows
                .map(
                  (s) => `
                  <div class="sb-slot-row">
                    <div>
                      <strong>${esc(s.styleName)}</strong>
                      <span class="sb-hint">${s.styleSlotItems.length} items</span>
                    </div>
                    <div class="sb-slot-actions">
                      <button class="lp-btn lp-btn-blue lp-btn-sm" data-apply-slot="${s.slotId}">Wear</button>
                      <button class="lp-btn lp-btn-white lp-btn-sm" data-del-slot="${s.slotId}">Delete</button>
                    </div>
                  </div>`,
                )
                .join('')
            : '<p class="sb-empty">No saved outfits yet.</p>'
        }
      </div>
    `;
  }

  private bindSlotsEvents(): void {
    if (!this.container) return;
    const input = this.container.querySelector<HTMLInputElement>('#sb-slot-name');
    input?.addEventListener('input', () => {
      this.newSlotName = input.value;
    });
    this.container.querySelector('#sb-btn-save-slot')?.addEventListener('click', async () => {
      const styleName = this.newSlotName.trim() || `Look ${(this.styleSlots?.usedSlotCount ?? 0) + 1}`;
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        const seqByCode = new Map(this.closetItems.map((it) => [it.itemCode, parseInt(it.invenSeq, 10)]));
        const items = this.equippedCodes.map((itemCode) => ({
          itemCode,
          inventorySeq: seqByCode.get(itemCode) ?? 0,
        }));
        await saveStyleSlot(styleName, items);
        soundEngine.playSfx('save');
        this.newSlotName = '';
        this.styleSlots = await fetchStyleSlots();
        this.notice = { kind: 'ok', text: `Saved "${styleName}".` };
      } catch (err) {
        this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Failed to save slot' };
      } finally {
        this.busy = false;
        this.render();
      }
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-apply-slot]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.dataset.applySlot);
        const slot = this.styleSlots?.styleSlotResponses.find((s) => s.slotId === id);
        if (slot) {
          this.equippedCodes = slot.styleSlotItems.map((i) => i.itemCode);
          this.mode = 'closet';
          this.notice = { kind: 'ok', text: `Loaded "${slot.styleName}". Tap Save Outfit to apply.` };
          this.emitAppearance();
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-del-slot]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.dataset.delSlot);
        this.busy = true;
        this.render();
        try {
          await deleteStyleSlot(id);
          this.styleSlots = await fetchStyleSlots();
          this.notice = { kind: 'ok', text: 'Deleted styling slot.' };
        } catch (err) {
          this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Delete failed' };
        } finally {
          this.busy = false;
          this.render();
        }
      });
    });
  }

  private renderFaceShopBody(): string {
    const keys = this.getFaceShopCategoryKeys();
    const cat = this.faceShop?.[this.faceShopTab] as { items?: Array<{ cd: string }> } | undefined;
    const list = (cat?.items ?? []).slice(0, 60);
    const isAnimal = this.faceShop?.avatarType === 'A';

    return `
      ${
        !isAnimal
          ? `<div class="sb-field"><label>Skin Tone (${formatSkinCode(this.facePreviewSkin)})</label>${this.renderSkinSwatches(this.facePreviewSkin, 'data-fs-skin')}</div>`
          : ''
      }
      <div class="sb-cat-strip">
        ${keys
          .map(
            (k) =>
              `<button class="sb-cat-btn" data-fs-tab="${esc(k)}" data-active="${this.faceShopTab === k}">${esc(k.replace(/^[MFA]/, ''))}</button>`,
          )
          .join('')}
      </div>
      <div class="sb-item-grid">
        ${list
          .map((it) => {
            const slot = itemSlot(it.cd);
            const selected = this.facePreviewParts.get(slot) === it.cd || this.equippedCodes.includes(it.cd);
            return this.renderItemTile(it.cd, selected);
          })
          .join('')}
      </div>
    `;
  }

  private bindFaceShopEvents(): void {
    if (!this.container) return;
    this.container.querySelectorAll<HTMLButtonElement>('[data-fs-skin]').forEach((b) => {
      b.addEventListener('click', () => {
        this.facePreviewSkin = Number(b.dataset.fsSkin ?? 0);
        this.emitAppearance();
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-fs-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this.faceShopTab = b.dataset.fsTab ?? '';
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) => {
      b.addEventListener('click', () => {
        const code = b.dataset.code;
        if (!code) return;
        this.facePreviewParts.set(itemSlot(code), code);
        this.emitAppearance();
        this.render();
      });
    });
    this.container.querySelector('#sb-btn-fs-buy')?.addEventListener('click', async () => {
      this.busy = true;
      this.notice = null;
      this.render();
      try {
        const saveList: Array<{ itemCode: string }> = [];
        const invenList: string[] = [];
        const isAnimal = this.faceShop?.avatarType === 'A';
        if (!isAnimal) {
          saveList.push({ itemCode: formatSkinCode(this.facePreviewSkin) });
        }
        for (const [slot, code] of this.facePreviewParts) {
          saveList.push({ itemCode: code });
          if (isAnimal && (slot === 'FA' || slot === 'EA' || slot === 'TL')) {
            invenList.push(code);
          }
        }
        const updated = await purchaseFaceShop(saveList, invenList);
        this.avatar = updated;
        this.equippedCodes = (updated.items ?? []).map((i) => i.cd);
        this.facePreviewParts.clear();
        this.notice = { kind: 'ok', text: 'Face Shop changes applied!' };
        this.emitAppearance();
      } catch (err) {
        this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Face Shop purchase failed' };
      } finally {
        this.busy = false;
        this.render();
      }
    });
  }

  private renderDyeBody(): string {
    return `
      <p class="sb-hint">Dyeable Items (${this.dyeBaseItems.length}) · Owned Dyes (${this.dyeInven.length})</p>
      <div class="sb-field">
        <label>1. Dyeable Garment</label>
        <div class="sb-item-grid">
          ${
            this.dyeBaseItems.length > 0
              ? this.dyeBaseItems
                  .map((b) =>
                    this.renderItemTile(b.itemCode, this.selectedBaseSeq === b.invenSeq, `seq ${b.invenSeq}`),
                  )
                  .join('')
              : '<p class="sb-empty">No dyeable garments owned yet.</p>'
          }
        </div>
      </div>
      <div class="sb-field">
        <label>2. Tone Layers &amp; Color Preview</label>
        <div class="sb-btn-row">
          <button class="lp-btn lp-btn-sm ${this.dyeLayers[0] ? 'lp-btn-coral' : 'lp-btn-white'}" id="sb-dye-l1">Tone 1</button>
          <button class="lp-btn lp-btn-sm ${this.dyeLayers[1] ? 'lp-btn-blue' : 'lp-btn-white'}" id="sb-dye-l2">Tone 2</button>
        </div>
        <div class="sb-inline-form">
          <input id="sb-dye-color" type="color" value="${esc(this.dyeCustomColor)}" />
          <input id="sb-dye-alpha" type="range" min="0" max="100" value="${this.dyeTransparency}" />
          <span class="sb-hint">${this.dyeTransparency}%</span>
        </div>
        <div class="sb-skin-row">
          ${this.dyePalette
            .slice(0, 14)
            .map(
              (hex) =>
                `<button class="sb-swatch" data-pal-hex="${esc(hex)}" data-active="${this.dyeCustomColor.toUpperCase() === hex.toUpperCase()}" style="background:${esc(hex)}" title="${esc(hex)}"></button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="sb-field">
        <label>3. Dye Shop</label>
        <div class="sb-slot-list">
          ${this.dyeShop
            .slice(0, 10)
            .map(
              (d) => `
              <div class="sb-slot-row">
                <div>
                  <strong>${esc(d.itemName)}</strong>
                  <span class="sb-hint">${d.dyeItemType} · ${d.price} ${d.coinUnit} · owned: ${d.count}</span>
                </div>
                <div class="sb-slot-actions">
                  <button class="lp-btn lp-btn-green lp-btn-sm" data-buy-dye="${d.itemNo}" data-dye-price="${d.price}">Buy</button>
                  ${
                    d.count > 0
                      ? `<button class="lp-btn lp-btn-blue lp-btn-sm" data-use-dye="${d.itemNo}" data-dye-kind="${d.dyeItemType}">Apply</button>`
                      : ''
                  }
                </div>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  private bindDyeEvents(): void {
    if (!this.container) return;
    this.container.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) => {
      b.addEventListener('click', () => {
        const base = this.dyeBaseItems.find((x) => x.itemCode === b.dataset.code);
        if (base) {
          this.selectedBaseSeq = base.invenSeq;
          this.emitAppearance();
          this.render();
        }
      });
    });
    this.container.querySelector('#sb-dye-l1')?.addEventListener('click', () => {
      this.dyeLayers[0] = !this.dyeLayers[0];
      this.emitAppearance();
      this.render();
    });
    this.container.querySelector('#sb-dye-l2')?.addEventListener('click', () => {
      this.dyeLayers[1] = !this.dyeLayers[1];
      this.emitAppearance();
      this.render();
    });
    const colEl = this.container.querySelector<HTMLInputElement>('#sb-dye-color');
    colEl?.addEventListener('input', () => {
      this.dyeCustomColor = colEl.value.toUpperCase();
      this.emitAppearance();
    });
    const alphaEl = this.container.querySelector<HTMLInputElement>('#sb-dye-alpha');
    alphaEl?.addEventListener('input', () => {
      this.dyeTransparency = Number(alphaEl.value);
      this.emitAppearance();
      this.render();
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-pal-hex]').forEach((b) => {
      b.addEventListener('click', () => {
        this.dyeCustomColor = (b.dataset.palHex ?? '#FF4E6F').toUpperCase();
        this.emitAppearance();
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-buy-dye]').forEach((b) => {
      b.addEventListener('click', async () => {
        const itemNo = Number(b.dataset.buyDye);
        const price = Number(b.dataset.dyePrice);
        this.busy = true;
        this.notice = null;
        this.render();
        try {
          const res = await buyDyeItem(itemNo, price);
          this.gems = res.balance;
          this.cb.onBalanceChange(res.balance);
          this.notice = { kind: 'ok', text: `Purchased dye #${itemNo}!` };
          await this.switchStudioTab('dye');
        } catch (err) {
          this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Dye purchase failed' };
          this.busy = false;
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-use-dye]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!this.selectedBaseSeq) {
          this.notice = { kind: 'err', text: 'Select a dyeable garment first.' };
          this.render();
          return;
        }
        const itemNo = Number(b.dataset.useDye);
        const kind = b.dataset.dyeKind;
        this.busy = true;
        this.notice = null;
        this.render();
        try {
          await applyDyeItem({
            itemNo,
            invenSeq: parseInt(this.selectedBaseSeq, 10),
            selectedLayer: [...this.dyeLayers],
            transparency: this.dyeTransparency,
            custom: kind === 'CUSTOM',
            colorCode: this.dyeCustomColor,
          });
          this.notice = { kind: 'ok', text: 'Dye applied!' };
          await this.loadClosetAndAvatar();
          await this.switchStudioTab('dye');
        } catch (err) {
          this.notice = { kind: 'err', text: err instanceof Error ? err.message : 'Dye apply failed' };
          this.busy = false;
          this.render();
        }
      });
    });
  }

  private bindStageControls(): void {
    this.container?.querySelector('#sb-ctrl-flip')?.addEventListener('click', () => this.toggleFacing());
    this.container?.querySelector('#sb-ctrl-anim')?.addEventListener('click', () => this.toggleAnimation());
  }
}
