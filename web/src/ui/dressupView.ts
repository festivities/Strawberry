/**
 * 1:1 LINE PLAY 10.1.0 Studio UI (`Closet.plist`, `ClosetCell.plist`, `Closet_StylingCell.plist`, `NaClosetLayer`):
 *   - Avatar Creation (Female / Male / Animal, 17 skin tones, preset sets, parts, nickname)
 *   - Closet (3 major tabs: Closet | Makeup | Styling; 8 Closet sub-tabs including Wearing hanger;
 *     7/5 Makeup sub-tabs including Wearing; 4-column hairline grid with top-left red checkmark & SHOP filler bags;
 *     My Colorants & SHOP top pills; Add styling; Recycle / SAVE / Reset footer)
 *   - Fashion Shop & My Colorants (Colorant Shop, Dye Inventory, live two-tone dye preview & apply)
 */

import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance, type AvatarRenderItem } from '../avatar/avatarRenderer';
import { HUMAN_SKIN_COLORS, NATIVE_BASE_CODES, skinNumber, type DyeTone } from '../avatar/colors';
import { equip, learnPlaces, type Places } from '../avatar/equip';
import { faceOnly, itemAssetBasePath, itemSlot } from '../avatar/itemcode';
import { AssetCache } from '../net/cache';
import { ApiError, buyRows, fashionItems, priceOf, type ShopRow } from '../net/gameApi';
import { itemName, loadItemNames } from '../net/itemNames';
import { TabCache, clearShopCaches, syncShopSession } from '../net/shopCache';
import { askBuy, coin, findRows, itemArt, onSearch, orderRows, shopToolsHtml, syncSortButton, type ShopOrder } from './screens/shop';
import {
  applyDyeItem,
  bookmarkStyleSlot,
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
  fetchStyleSlots,
  modifyStyleSlot,
  purchaseStyleSlot,
  saveAvatarOutfit,
  saveStyleSlot,
  type AvatarInfo,
  type ClosetInventoryItem,
  type CreationCatalogResponse,
  type CreationSetItem,
  type DyeBaseItem,
  type DyeShopItem,
  type StyleSlot,
  type StyleSlotListResponse,
} from '../net/avatarApi';
import { resolveAssetUrl } from '../net/urls';
import {
  buildStylingAvatarItems,
  buildWearingClosetList,
  buildWearingMakeupList,
  CLOSET_DEFAULT_DESCRIPT,
  CLOSET_RESET_OPTIONS,
  closetFillerCount,
  closetSubTabs,
  FASHION_DEFAULT_DESCRIPT,
  FASHION_RESET_OPTIONS,
  fashionSubTabs,
  fashionUndressedCodes,
  filterClosetItems,
  filterMakeupItems,
  isClosetDirty,
  isFashionShopDirty,
  MAKEUP_EMPTY_TEXT,
  makeupSubTabs,
  outfitsDiffer,
  restoreOriginalFace,
  restoreSavedCloset,
  sortStyleSlots,
  stripUnownedBaseCodes,
  stylingGridCells,
  toggleClosetEquip,
  UNSAVED_LEAVE_MESSAGE,
  withPreviewBase,
  type ClosetMajorTab,
  type ClosetSubTab,
  type MakeupSubTab,
  type StylingSortMode,
} from './closetLogic';
import { ask, backButton, choose, errorText, esc, icon, keepFocus, promptText } from './dom';
import { bindVScroll, vscrollChromeHtml } from './hscroll';

export type StudioMode = 'create' | 'closet' | 'fashion' | 'slots' | 'dye';

/** Tiles added per scroll step; a tab can hold thousands. */
const FASHION_PAGE = 48;
const FASHION_TAB_IDS = ['HAIR', 'DRESS', 'TOPS', 'BTTM', 'SHOE', 'ACC'] as const;

export interface DressupCallbacks {
  onBack: () => void;
  onModeChange?: (mode: StudioMode) => void;
  onPurchase: () => void;
  onRecycle: () => void;
  onOpenGacha: () => void;
  onOpenFaceShop: () => void;
  /** The outfit was saved. */
  onSaved: () => void;
  cdnHost: () => string;
  onAppearanceChange: (appearance: AvatarAppearance) => void;
  onBalanceChange: (gems: number) => void;
  onAvatarCreated: (aid: string, name: string) => void;
}

const SLOT_LABELS: Record<string, string> = {
  ALL: 'All',
  HA: 'Hair',
  HE: 'Face',
  FA: 'Face',
  EY: 'Eyes',
  EB: 'Eyebrows',
  NO: 'Nose',
  MO: 'Mouth',
  EA: 'Ears',
  TL: 'Tail',
  TO: 'Top',
  ON: 'Dress',
  PA: 'Bottom',
  SH: 'Shoes',
  AH: 'Hat',
  AE: 'Accessories',
  FE: 'Makeup',
};

const PART_LABELS: Record<string, string> = {
  SET: 'Sets',
  DRESS: 'Fashion',
  EYE: 'Eyes',
  BROW: 'Eyebrows',
  NOSE: 'Nose',
  MOUTH: 'Mouth',
  FACE: 'Face',
  FHAIR: 'Hair',
  EAR: 'Ears',
  TAIL: 'Tail',
  ETC: 'Accessories',
};

export class DressupController {
  private readonly cb: DressupCallbacks;
  private container: HTMLElement | null = null;

  mode: StudioMode = 'closet';
  private pendingMode: StudioMode | null = null;
  private returnToCloset = false;
  facingRight = true;
  animation: 'idle' | 'walk' | 'action_preview' = 'action_preview';
  animationStart = 0;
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

  // Closet, Makeup & Styling state (Closet.plist)
  closetItems: ClosetInventoryItem[] = [];
  basicFaceCodes: string[] = [];
  majorTab: ClosetMajorTab = 'closet';
  closetSub: ClosetSubTab = 'ALL';
  makeupSub: MakeupSubTab = 'ALL';
  stylingSort: StylingSortMode = 'newest';
  private wearingClosetSnapshot: ClosetInventoryItem[] = [];
  private wearingMakeupSnapshot: ClosetInventoryItem[] = [];
  private selectedDescript = '';
  private activeSlotId: number | null = null;

  equippedCodes: string[] = [];
  private readonly places: Places = new Map();
  private readonly files = new AssetCache();
  itemDyes = new Map<string, DyeTone[]>();
  styleSlots: StyleSlotListResponse | null = null;
  private stylingEngine: AvatarEngine | null = null;
  private stylingRafId = 0;
  private stylingRenderEpoch = 0;
  private leaveConfirmPending: Promise<boolean> | null = null;

  // Fashion Shop state: rows of the open tab, and the ones tried on
  fashionTab = 'TOPS';
  fashionRows: ShopRow[] = [];
  fashionShown = FASHION_PAGE;
  fashionOrder: ShopOrder = 'asc';
  /** True after tapping `"Remove all hair and clothes"` in Fashion Shop (`NaFashionShopLayer::DefaultAvata` 0x172b448). */
  fashionUndressed = false;
  /** Search text of the Fashion shop, and what it found; both empty while browsing. */
  shopQuery = '';
  private found: ShopRow[] | null = null;
  cart: ShopRow[] = [];
  private fashionDescript = '';
  private fashionDescriptCode: string | null = null;
  private syncFashionVScroll: () => void = () => undefined;
  private readonly fashionCache = new TabCache<ShopRow>();
  private shopObserver: IntersectionObserver | null = null;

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

  private get isAnimal(): boolean {
    return (this.avatar?.gender ?? 'FEMALE').toUpperCase() === 'ANIMAL';
  }

  mount(container: HTMLElement, aid: string): void {
    this.container = container;
    this.aid = aid;
    this.notice = null;
    this.selectedDescript = '';
    this.activeSlotId = null;
    this.animationStart = performance.now();
    if (!aid || aid === '0') {
      this.mode = 'create';
      this.returnToCloset = false;
      void this.loadCreation();
    } else {
      if (this.mode === 'create') {
        this.mode = 'closet';
      }
      const next = this.pendingMode;
      this.pendingMode = null;
      this.returnToCloset = false;
      if (next === 'slots') {
        this.mode = 'closet';
        this.majorTab = 'styling';
      } else if (next) {
        this.mode = 'closet';
      } else {
        this.mode = 'closet';
        this.majorTab = 'closet';
      }
      void this.loadClosetAndAvatar().then(() => {
        if (next === 'slots') return this.ensureStyleSlots();
        if (next && next !== 'closet') return this.switchStudioTab(next, false);
      });
    }
    this.render();
  }

  unmount(): void {
    this.stopStylingLoop();
    this.shopObserver?.disconnect();
    this.shopObserver = null;
    if (typeof document !== 'undefined') delete document.body.dataset.studioMode;
    this.container = null;
  }

  /**
   * True when the player has unsaved outfit/makeup changes in Closet or try-on/undressed state in Fashion Shop
   * (`NaClosetLayer::ShowSaveAvatarMessageBox` 0x1fef59c, `NaFashionShopLayer::keyBackClicked` 0x169cf30 [S]).
   */
  hasUnsavedChanges(): boolean {
    if (!this.avatar) return false;
    if (this.mode === 'closet') {
      return isClosetDirty(this.equippedCodes, this.savedAvatarCodes());
    }
    if (this.mode === 'fashion') {
      return isFashionShopDirty(this.cart.length, this.fashionUndressed);
    }
    return false;
  }

  /** Discards unsaved Closet / Fashion Shop changes back to the last saved outfit (`ResetAvatar(true)`). */
  discardUnsavedChanges(): void {
    if (!this.avatar) return;
    if (this.mode === 'closet') {
      this.equippedCodes = this.savedAvatarCodes();
      this.restoreItemDyes();
      this.activeSlotId = null;
      this.selectedDescript = '';
      this.refreshWearingSnapshots();
    } else if (this.mode === 'fashion') {
      this.cart = [];
      this.fashionUndressed = false;
      this.fashionDescript = '';
      this.fashionDescriptCode = null;
    }
    this.emitAppearance();
  }

  /**
   * Shows the 1:1 `"Changes have not been\nsaved. Continue?"` prompt (`NaMessageBox(10056, 8)`: NO / YES) if dirty.
   * Resolves true (and discards unsaved state) when the player confirms or there are no unsaved changes.
   */
  async confirmLeave(
    askFn: (text: string, ok?: string, cancel?: string | null) => Promise<boolean> = ask,
  ): Promise<boolean> {
    if (!this.hasUnsavedChanges()) return true;
    if (this.leaveConfirmPending) return this.leaveConfirmPending;
    const task = (async () => {
      const ok = await askFn(UNSAVED_LEAVE_MESSAGE, 'YES', 'NO');
      if (ok) this.discardUnsavedChanges();
      return ok;
    })();
    this.leaveConfirmPending = task;
    try {
      return await task;
    } finally {
      if (this.leaveConfirmPending === task) this.leaveConfirmPending = null;
    }
  }

  private stopStylingLoop(): void {
    this.stylingRenderEpoch++;
    if (this.stylingRafId) {
      cancelAnimationFrame(this.stylingRafId);
      this.stylingRafId = 0;
    }
  }

  /** Clears session-scoped studio state and cached Fashion tabs on sign-out. */
  reset(): void {
    this.unmount();
    this.stylingEngine = null;
    this.aid = '0';
    this.avatar = null;
    this.closetItems = [];
    this.basicFaceCodes = [];
    this.equippedCodes = [];
    this.wearingClosetSnapshot = [];
    this.wearingMakeupSnapshot = [];
    this.itemDyes.clear();
    this.styleSlots = null;
    this.fashionRows = [];
    this.fashionOrder = 'asc';
    this.fashionUndressed = false;
    this.fashionDescript = '';
    this.fashionDescriptCode = null;
    this.clearSearch();
    this.cart = [];
    this.notice = null;
    this.fashionCache.clear();
  }

  toggleFacing(): void {
    this.facingRight = !this.facingRight;
    this.animationStart = performance.now();
    this.emitAppearance();
    this.render();
  }

  toggleAnimation(): void {
    this.animation = this.animation === 'walk' ? 'action_preview' : 'walk';
    this.animationStart = performance.now();
    this.emitAppearance();
    this.render();
  }

  private triggerActionPreview(): void {
    this.animation = 'action_preview';
    this.animationStart = performance.now();
  }

  private emitAppearance(): void {
    if (this.mode === 'create') {
      this.cb.onAppearanceChange({
        animal: this.createSex === 'A',
        skin: this.createSkin,
        items: this.createSelected.map((code) => ({ code })),
        facingRight: this.facingRight,
        animation: this.animation,
        animationStart: this.animationStart,
      });
      return;
    }

    const animal = this.isAnimal;
    const skin = skinNumber(this.avatar?.skin);

    const rawCodes = this.mode === 'fashion' ? this.triedOn(this.cart) : [...this.equippedCodes];
    const codes = withPreviewBase(rawCodes, this.avatar?.gender);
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
      animationStart: this.animationStart,
    });
  }

  private async loadCreation(): Promise<void> {
    this.busy = true;
    this.render();
    try {
      this.creationCatalog = await fetchCreationCatalog();
      this.applyCreationSex(this.createSex);
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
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
    const loadAid = this.aid;
    this.busy = true;
    this.render();
    try {
      const [av, closet, gemBalance] = await Promise.all([
        fetchAvatarInfo(loadAid),
        fetchClosetItems(),
        fetchCoinBalance('GEM').catch(() => 0),
      ]);
      if (this.aid !== loadAid) return;
      this.avatar = av;
      syncShopSession(loadAid, av.gender);
      this.closetItems = closet.inventoryList ?? [];
      this.basicFaceCodes = (closet.basicFaceList ?? []).map((b) => b.itemCode);
      this.gems = gemBalance;
      this.cb.onBalanceChange(gemBalance);

      this.equippedCodes = this.savedAvatarCodes();
      this.restoreItemDyes();
      this.refreshWearingSnapshots();
      this.triggerActionPreview();
      this.emitAppearance();
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private savedAvatarCodes(): string[] {
    return stripUnownedBaseCodes(
      (this.avatar?.items ?? []).map((i) => i.cd),
      this.closetItems,
    );
  }

  private restoreItemDyes(): void {
    this.itemDyes.clear();
    for (const it of this.closetItems) {
      if (it.colorAndTransparencies && it.colorAndTransparencies.length > 0) {
        this.itemDyes.set(it.itemCode, it.colorAndTransparencies);
      }
    }
    for (const it of this.avatar?.items ?? []) {
      if (it.colorAndTransparencies && it.colorAndTransparencies.length > 0) {
        this.itemDyes.set(it.cd, it.colorAndTransparencies);
      }
    }
  }

  private refreshWearingSnapshots(): void {
    this.wearingClosetSnapshot = buildWearingClosetList(this.equippedCodes, this.closetItems);
    this.wearingMakeupSnapshot = buildWearingMakeupList(this.equippedCodes, this.closetItems, this.isAnimal);
  }

  private async ensureStyleSlots(force = false): Promise<void> {
    if (this.styleSlots && !force) return;
    this.busy = true;
    this.render();
    try {
      this.styleSlots = await fetchStyleSlots();
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /** Opens the studio on a tab from the MENU; `mount` follows. */
  openAt(mode: StudioMode): void {
    this.pendingMode = mode;
  }

  private async switchStudioTab(next: StudioMode, fromCloset: boolean): Promise<void> {
    this.clearSearch();
    this.fashionShown = FASHION_PAGE;
    this.fashionOrder = 'asc';
    this.fashionUndressed = false;
    this.notice = null;
    if (next === 'slots') {
      this.mode = 'closet';
      this.majorTab = 'styling';
      this.returnToCloset = false;
      this.emitAppearance();
      this.render();
      await this.ensureStyleSlots();
      return;
    }
    this.returnToCloset = fromCloset && (next === 'fashion' || next === 'dye');
    this.mode = next;
    this.cb.onModeChange?.(this.mode);
    if (next === 'fashion') {
      this.cart = [];
      this.fashionDescript = '';
      this.fashionDescriptCode = null;
      await this.loadFashion(this.fashionTab);
    } else if (next === 'dye') {
      await this.loadDye();
    } else if (next === 'closet') {
      this.refreshWearingSnapshots();
    }
    this.emitAppearance();
    this.render();
  }

  private async loadDye(keepNotice = false): Promise<void> {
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
      if (!keepNotice) this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
    }
  }

  /** Fitting-room baseline in Fashion Shop: either the worn outfit or the stripped face-only base (`DefaultAvatarSet` 0x170ada0). */
  private fashionBaseCodes(): string[] {
    return this.fashionUndressed ? fashionUndressedCodes(this.equippedCodes, this.isAnimal) : this.equippedCodes;
  }

  /** The fitting-room baseline with shop try-on items layered over it. */
  private triedOn(rows: ShopRow[]): string[] {
    return rows.reduce(
      (codes, r) => (codes.includes(r.itemCode) ? codes : equip(r.itemCode, codes, this.places)),
      this.fashionBaseCodes(),
    );
  }

  /** Toggles ascending / descending display order in Fashion Shop and resets pagination to page 1 at the top. */
  toggleFashionOrder(): void {
    this.fashionOrder = this.fashionOrder === 'asc' ? 'desc' : 'asc';
    this.fashionShown = FASHION_PAGE;
    const scrollEl = this.container?.querySelector<HTMLElement>('.sb-studio-scroll');
    if (scrollEl) scrollEl.scrollTop = 0;
    this.render();
  }

  /** 1:1 `NaFashionShopLayer::CButtonHandler` #506 (`ResetAvata` 0x172ae8c / `DefaultAvata` 0x172b448). */
  async handleFashionReset(
    pickFn: (text: string, options: readonly string[]) => Promise<number> = choose,
  ): Promise<void> {
    soundEngine.playSfx('click');
    const pick = await pickFn('', FASHION_RESET_OPTIONS);
    if (pick < 0 || !this.avatar) return;
    this.cart = [];
    this.notice = null;
    this.fashionDescript = '';
    this.fashionDescriptCode = null;
    if (pick === 0) {
      this.fashionUndressed = false;
      this.equippedCodes = this.savedAvatarCodes();
      this.restoreItemDyes();
      this.refreshWearingSnapshots();
    } else {
      this.fashionUndressed = true;
    }
    this.triggerActionPreview();
    this.emitAppearance();
    this.render();
  }

  /** 1:1 `NaClosetLayer::CButtonHandler` #991 (`ResetAvatar` 0x2046d2c / `ClearAllSafeDeleteCurSelectItems` 0x2044dbc). */
  async handleClosetReset(
    pickFn: (text: string, options: readonly string[]) => Promise<number> = choose,
  ): Promise<void> {
    soundEngine.playSfx('click');
    const pick = await pickFn('', CLOSET_RESET_OPTIONS[this.majorTab]);
    if (pick < 0 || !this.avatar) return;
    if (pick === 0) {
      this.equippedCodes = restoreSavedCloset(this.equippedCodes, this.savedAvatarCodes(), this.majorTab);
      if (this.majorTab !== 'makeup') this.restoreItemDyes();
    } else if (this.majorTab === 'closet') {
      this.equippedCodes = faceOnly(this.equippedCodes);
    } else if (this.majorTab === 'makeup') {
      this.equippedCodes = restoreOriginalFace(this.equippedCodes, this.basicFaceCodes);
    } else {
      this.equippedCodes = restoreOriginalFace(faceOnly(this.equippedCodes), this.basicFaceCodes);
    }
    this.activeSlotId = null;
    this.selectedDescript = '';
    this.refreshWearingSnapshots();
    this.triggerActionPreview();
    this.emitAppearance();
    this.render();
  }

  async loadFashion(tab: string): Promise<void> {
    this.fashionTab = tab;
    this.fashionShown = FASHION_PAGE;
    this.fashionRows = [];
    this.notice = null;
    this.clearSearch();
    const scrollEl = this.container?.querySelector<HTMLElement>('.sb-studio-scroll');
    if (scrollEl) scrollEl.scrollTop = 0;
    const searchEl = this.container?.querySelector<HTMLInputElement>('#sb-shop-search');
    if (searchEl) searchEl.value = '';
    this.busy = true;
    this.render();
    try {
      const rows = await this.fashionOf(tab);
      if (this.fashionTab !== tab) return;
      this.fashionRows = rows;
    } catch (err) {
      if (this.fashionTab !== tab) return;
      this.notice = { kind: 'err', text: errorText(err) };
    }
    this.busy = false;
    this.render();
  }

  /** What a Fashion tab sells and the player does not own. */
  private async fashionOf(tab: string): Promise<ShopRow[]> {
    const gender = (this.avatar?.gender ?? 'FEMALE').toUpperCase();
    const prefix = gender === 'ANIMAL' ? 'A' : gender === 'MALE' ? 'M' : 'F';
    const key = prefix + tab;
    const rows = await this.fashionCache.get(key, () => fashionItems(key), `${this.aid}:${prefix}`);
    const owned = new Set(this.closetItems.map((i) => i.itemCode));
    return rows.filter((r) => !owned.has(r.itemCode));
  }

  private clearSearch(): void {
    this.shopQuery = '';
    this.found = null;
  }

  /** Looks through every tab of the open shop without tearing down `#sb-shop-search`. */
  async search(query: string): Promise<void> {
    this.clearSearch();
    this.shopQuery = query;
    this.fashionShown = FASHION_PAGE;
    this.notice = null;
    const scrollEl = this.container?.querySelector<HTMLElement>('.sb-studio-scroll');
    if (scrollEl) scrollEl.scrollTop = 0;
    this.busy = Boolean(query);
    this.render();
    if (!query) return;
    const current = () => this.shopQuery === query;
    try {
      const all = await Promise.all(FASHION_TAB_IDS.map((id) => this.fashionOf(id)));
      const found = await findRows(all.flat(), query);
      if (current()) this.found = found;
    } catch (err) {
      if (current()) this.notice = { kind: 'err', text: errorText(err) };
    }
    if (!current()) return;
    this.busy = false;
    this.render();
  }

  private updateFashionDescript(row: ShopRow | null): void {
    const syncEl = (text: string) => {
      const el = this.container?.querySelector<HTMLElement>('#fashion-descript');
      if (el) el.textContent = text;
    };
    if (!row) {
      this.fashionDescriptCode = null;
      this.fashionDescript = '';
      syncEl(FASHION_DEFAULT_DESCRIPT);
      return;
    }
    const code = row.itemCode;
    this.fashionDescriptCode = code;
    const known = itemName(row);
    if (known) {
      this.fashionDescript = known;
      syncEl(known);
      return;
    }
    this.fashionDescript = '';
    syncEl(FASHION_DEFAULT_DESCRIPT);
    if (typeof fetch !== 'function') return;
    void loadItemNames([code])
      .then(() => {
        if (this.fashionDescriptCode !== code) return;
        const resolved = itemName({ itemCode: code });
        if (!resolved) return;
        this.fashionDescript = resolved;
        syncEl(resolved);
      })
      .catch(() => undefined);
  }

  /** 1:1 `FashionShopCell.plist` cell (80×90 pt, 4 across): `fashionshop_select_on.png`, SALE/RARE flag, gem/cash price. */
  private renderFashionCell(row: ShopRow, picked: boolean): string {
    const cost = priceOf(row);
    const onSale = cost < row.price;
    const isCash = row.paymentType === 'CASH';
    const code = row.petSkinCode || row.elementItemCodes?.[0] || row.itemCode;
    const label = itemName(row);
    const coinImg = isCash ? 'common_deco_home_cash.png' : 'common_deco_gem.png';
    return `
      <button class="lp-fashion-tile" type="button" data-item="${esc(row.itemCode)}" ${label ? `data-name="${esc(label)}"` : ''} data-active="${picked}" aria-pressed="${picked}" ${row.soldout ? 'disabled' : ''} aria-label="${esc(label || 'Item')}, ${cost} ${isCash ? 'Cash' : 'Gems'}">
        ${row.sellingIconType === 'SALE' ? '<i class="lp-fashion-flag lp-fashion-flag-sale" aria-label="SALE"></i>' : row.sellingIconType === 'RARE' ? '<i class="lp-fashion-flag lp-fashion-flag-rare" aria-label="RARE"></i>' : ''}
        <span class="lp-fashion-art">${itemArt(code, this.cb.cdnHost())}</span>
        <span class="lp-fashion-price">
          <img class="lp-fashion-coin" src="/ui_assets/UIImage_hd/${coinImg}" alt="${isCash ? 'Cash' : 'Gems'}" />
          ${onSale ? `<s class="lp-fashion-exprice">${row.price.toLocaleString()}</s><span class="lp-fashion-sale-price">${cost.toLocaleString()}</span>` : `<span>${cost.toLocaleString()}</span>`}
        </span>
      </button>`;
  }

  private renderFashionGridInner(): string {
    const picked = new Set(this.cart.map((r) => r.itemCode));
    const ordered = this.shopRows;
    const rows = ordered.slice(0, this.fashionShown);
    if (rows.length === 0) {
      return `<p class="sb-empty lp-fashion-empty">${this.busy ? 'Loading' : this.shopQuery ? 'No results found.' : 'Empty'}</p>`;
    }
    return `${rows.map((r) => this.renderFashionCell(r, picked.has(r.itemCode))).join('')}${rows.length < ordered.length ? '<i class="lp-page-end"></i>' : ''}`;
  }

  private fashionFooterCostHtml(): string {
    const sum = (cash: boolean) =>
      this.cart.filter((r) => (r.paymentType === 'CASH') === cash).reduce((n, r) => n + priceOf(r), 0);
    const gems = sum(false);
    const cash = sum(true);
    const parts: string[] = [];
    if (gems > 0) parts.push(`<span class="lp-fashion-cost-chip">${coin('GEM')}${gems.toLocaleString()}</span>`);
    if (cash > 0) parts.push(`<span class="lp-fashion-cost-chip">${coin('CASH')}${cash.toLocaleString()}</span>`);
    return parts.join('');
  }

  private bindFashionGridEvents(root: HTMLElement): void {
    const grid = root.querySelector<HTMLElement>('#fashion-grid-host');
    if (!grid) return;
    const ordered = this.shopRows;
    grid.querySelectorAll<HTMLElement>('.lp-fashion-tile').forEach((b, i) =>
      b.addEventListener('click', async () => {
        const row = ordered[i];
        if (!row) return;
        soundEngine.playSfx('click');
        await this.learn([row.itemCode, ...this.cart.map((r) => r.itemCode), ...this.fashionBaseCodes()]);
        const wasPicked = this.cart.some((r) => r.itemCode === row.itemCode);
        if (wasPicked) {
          this.cart = this.cart.filter((r) => r.itemCode !== row.itemCode);
          this.updateFashionDescript(this.cart.at(-1) ?? null);
        } else {
          const next = [...this.cart, row];
          const worn = this.triedOn(next); // a dress takes the place of a top in the cart as well
          this.cart = next.filter((r) => worn.includes(r.itemCode));
          this.updateFashionDescript(row);
        }
        this.triggerActionPreview();
        this.emitAppearance();
        this.render();
      }),
    );
    this.shopObserver?.disconnect();
    this.shopObserver = null;
    const end = grid.querySelector('.lp-page-end');
    if (!end || typeof IntersectionObserver === 'undefined') return;
    const scrollEl = root.querySelector<HTMLElement>('.sb-studio-scroll');
    const watch = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        if (this.shopObserver === watch) this.shopObserver = null;
        this.fashionShown += FASHION_PAGE;
        this.render();
      },
      { root: scrollEl, rootMargin: '200px' },
    );
    this.shopObserver = watch;
    watch.observe(end);
  }

  /**
   * 1:1 `FashionShop.plist` & `FashionShopCell.plist` screen with QoL search, sort, and vertical scrollbar.
   * Updates `#fashion-grid-host`, category tabs, description bar, and footer in place whenever already mounted
   * so mobile Safari / Android Gboard keyboards never lose focus or drop IME state mid-search.
   */
  private renderFashionScreen(noticeHtml: string): void {
    const root = this.container;
    if (!root) return;
    const subs = fashionSubTabs(this.isAnimal);
    const descript = this.fashionDescript || FASHION_DEFAULT_DESCRIPT;
    const scrollKey = `fashion:${this.fashionTab}:${this.shopQuery}:${this.fashionOrder}`;

    const existingGrid = root.querySelector<HTMLElement>('#fashion-grid-host');
    if (existingGrid) {
      const noticeHost = root.querySelector<HTMLElement>('#fashion-notice-host');
      if (noticeHost) noticeHost.innerHTML = noticeHtml;
      const descEl = root.querySelector<HTMLElement>('#fashion-descript');
      if (descEl) descEl.textContent = descript;
      const animBtn = root.querySelector<HTMLElement>('#sb-ctrl-anim');
      if (animBtn) animBtn.dataset.active = String(this.animation === 'walk');
      root.querySelectorAll<HTMLButtonElement>('[data-fashion-tab]').forEach((btn, idx) => {
        const t = subs[idx];
        if (!t) return;
        const on = !this.shopQuery && this.fashionTab === t.id;
        btn.dataset.active = String(on);
        btn.setAttribute('aria-selected', String(on));
        const img = btn.querySelector<HTMLImageElement>('img');
        if (img) img.src = `/ui_assets/UIImage_hd/${on ? t.on : t.off}`;
      });
      const sortBtn = root.querySelector<HTMLButtonElement>('[data-shop-sort]');
      if (sortBtn) syncSortButton(sortBtn, this.fashionOrder);
      const scrollEl = root.querySelector<HTMLElement>('.sb-studio-scroll');
      if (scrollEl) scrollEl.dataset.keep = scrollKey;

      existingGrid.innerHTML = this.renderFashionGridInner();
      this.bindFashionGridEvents(root);

      const costHost = root.querySelector<HTMLElement>('#fashion-footer-cost');
      if (costHost) costHost.innerHTML = this.fashionFooterCostHtml();
      const buyBtn = root.querySelector<HTMLButtonElement>('#sb-btn-fashion-buy');
      if (buyBtn) buyBtn.disabled = this.busy || this.cart.length === 0;
      const badgeEl = root.querySelector<HTMLElement>('#fashion-cart-badge');
      if (badgeEl) {
        badgeEl.hidden = this.cart.length === 0;
        badgeEl.textContent = String(this.cart.length);
        badgeEl.setAttribute('aria-label', `${this.cart.length} selected`);
      }
      const resetBtn = root.querySelector<HTMLButtonElement>('#fashion-btn-reset');
      if (resetBtn) resetBtn.disabled = this.busy;
      this.syncFashionVScroll();
      return;
    }

    root.innerHTML = `
      <div class="sb-studio-layout lp-closet-layout lp-fashion-layout">
        <div class="sb-stage-hud lp-closet-stage-hud lp-fashion-stage-hud">
          <div class="lp-closet-top-bar">
            ${backButton('sb-studio-back', this.returnToCloset ? 'Closet' : 'Back', this.returnToCloset ? '' : 'lp-phone-only')}
            <div class="lp-closet-top-actions lp-desk-only">
              <button id="sb-substudio-closet" class="lp-closet-pill lp-closet-pill-pink" type="button" aria-label="Closet">‹ Closet</button>
            </div>
          </div>
          <div class="lp-closet-stage-bottom">
            <div class="sb-stage-controls lp-desk-only">
              <button id="sb-ctrl-flip" class="lp-top" type="button" aria-label="Rotate">${icon('myroom_ic_random')}</button>
              <button id="sb-ctrl-anim" class="lp-top" type="button" data-active="${this.animation === 'walk'}">Action</button>
            </div>
          </div>
        </div>
        <aside class="sb-studio-panel lp-closet-panel lp-fashion-panel">
          <div id="fashion-descript" class="lp-closet-descript">${esc(descript)}</div>
          <div class="lp-closet-cats lp-fashion-cats" role="tablist" aria-label="Fashion Categories">
            ${subs
              .map((t) => {
                const on = !this.shopQuery && this.fashionTab === t.id;
                return `<button class="lp-closet-cat" type="button" role="tab" aria-selected="${on}" data-fashion-tab="${t.id}" data-active="${on}" aria-label="${esc(t.label)}" title="${esc(t.label)}"><img src="/ui_assets/UIImage_hd/${on ? t.on : t.off}" alt="" /></button>`;
              })
              .join('')}
          </div>
          <div class="lp-fashion-tools">${shopToolsHtml(this.shopQuery, this.fashionOrder, 'sb-shop-search')}</div>
          <div id="fashion-notice-host">${noticeHtml}</div>
          <div class="lp-vscroll-wrap lp-fashion-scroll-wrap">
            <div class="sb-studio-scroll lp-closet-scroll lp-fashion-scroll" data-keep="${esc(scrollKey)}">
              <div id="fashion-grid-host" class="lp-fashion-grid">${this.renderFashionGridInner()}</div>
            </div>
            ${vscrollChromeHtml('Scroll Fashion Shop')}
          </div>
          <div class="sb-panel-footer lp-closet-footer lp-fashion-footer">
            <span id="fashion-footer-cost" class="lp-fashion-footer-cost">${this.fashionFooterCostHtml()}</span>
            <span class="lp-fashion-buy-wrap">
              <button id="sb-btn-fashion-buy" class="lp-closet-save lp-fashion-buy" type="button" ${this.busy || this.cart.length === 0 ? 'disabled' : ''}>BUY</button>
              <span id="fashion-cart-badge" class="lp-fashion-cart-badge" ${this.cart.length === 0 ? 'hidden' : ''} aria-label="${this.cart.length} selected">${this.cart.length}</span>
            </span>
            <button id="fashion-btn-reset" class="lp-closet-icon-btn" type="button" aria-label="Reset" title="Reset" ${this.busy ? 'disabled' : ''}><img src="/ui_assets/UIImage_hd/common_btn_reset.png" alt="" /></button>
          </div>
        </aside>
      </div>
    `;

    this.bindStageControls();
    root.querySelector('#sb-substudio-closet')?.addEventListener('click', () => {
      void this.confirmLeave().then((ok) => {
        if (ok) void this.switchStudioTab('closet', false);
      });
    });
    const box = root.querySelector<HTMLInputElement>('#sb-shop-search');
    if (box) onSearch(box, (query) => void this.search(query));
    root.querySelector('[data-shop-sort]')?.addEventListener('click', () => this.toggleFashionOrder());
    root.querySelectorAll<HTMLElement>('[data-fashion-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        soundEngine.playSfx('click');
        void this.loadFashion(b.dataset.fashionTab ?? 'TOPS');
      }),
    );
    root.querySelector('#sb-btn-fashion-buy')?.addEventListener('click', () => void this.buyCart());
    root.querySelector('#fashion-btn-reset')?.addEventListener('click', () => void this.handleFashionReset());
    const vWrap = root.querySelector<HTMLElement>('.lp-fashion-scroll-wrap');
    const vScroll = root.querySelector<HTMLElement>('.lp-fashion-scroll');
    this.syncFashionVScroll = vWrap && vScroll ? bindVScroll(vWrap, vScroll) : () => undefined;
    this.bindFashionGridEvents(root);
  }

  get shopRows(): ShopRow[] {
    const rows = this.shopQuery ? (this.found ?? []) : this.fashionRows;
    return orderRows(rows, this.fashionOrder);
  }

  /** Buys what is tried on, then wears it, keeping current scroll, pagination, and search query intact. */
  async buyCart(
    confirm: (rows: ShopRow[]) => Promise<boolean> = (rows) => askBuy(rows, this.cb.cdnHost()),
  ): Promise<void> {
    if (this.cart.length === 0 || !(await confirm(this.cart))) return;
    const buyAid = this.aid;
    const boughtTab = this.fashionTab;
    const outfit = this.triedOn(this.cart);
    this.busy = true;
    this.render();
    let saved = false;
    try {
      await buyRows('dress', this.cart);
      if (this.aid !== buyAid) return;
      this.cart = [];
      this.fashionUndressed = false;
      this.fashionDescript = '';
      this.fashionDescriptCode = null;
      this.closetItems = (await fetchClosetItems()).inventoryList ?? [];
      if (this.aid !== buyAid) return;
      const owned = new Set(this.closetItems.map((i) => i.itemCode));
      this.equippedCodes = outfit;
      this.refreshWearingSnapshots();
      this.cb.onPurchase();
      // Update visible rows in place without clearing fashionRows, resetting fashionShown, or wiping shopQuery.
      this.fashionRows = this.fashionRows.filter((r) => !owned.has(r.itemCode));
      if (this.found) this.found = this.found.filter((r) => !owned.has(r.itemCode));
      this.fashionRows = await this.fashionOf(boughtTab).catch(() => this.fashionRows);
      if (this.aid !== buyAid) return;
      saved = await this.saveOutfit(true);
      if (this.aid !== buyAid) return;
      if (saved) this.notice = { kind: 'ok', text: 'Purchase Complete!' };
    } catch (err) {
      if (this.aid !== buyAid) return;
      if (err instanceof ApiError && err.code === '61003') clearShopCaches();
      this.notice = { kind: 'err', text: errorText(err) };
    }
    this.busy = false;
    this.emitAppearance();
    this.render();
    if (saved) this.cb.onSaved();
  }

  /** Reads where on the body `codes` and the worn things go, before `equip` needs it. */
  private learn(codes: readonly string[]): Promise<void> {
    return learnPlaces(this.places, codes, this.files, this.cb.cdnHost());
  }

  private dpUrl(code: string): string {
    const base = itemAssetBasePath(code);
    if (!base) return '';
    return resolveAssetUrl(`${base}/dp.png`, this.cb.cdnHost());
  }

  private renderItemTile(code: string, active: boolean, extraTag = ''): string {
    const url = this.dpUrl(code);
    const slot = itemSlot(code);
    const name = SLOT_LABELS[slot] ?? '';
    // An item without a preview picture shows its first worn part instead.
    const part = url.replace(/dp\.png$/, '0_0.png');
    return `
      <button class="sb-item-tile" type="button" data-code="${esc(code)}" data-item="${esc(code)}" data-active="${active}" aria-pressed="${active}" aria-label="${esc(name)}">
        <img src="${esc(url)}" alt="" loading="lazy" onerror="this.onerror=()=>this.remove();this.src='${esc(part)}'" />
        ${extraTag ? `<small>${esc(extraTag)}</small>` : ''}
      </button>
    `;
  }

  /** 1:1 `ClosetCell.plist` cell: 80×90 aspect, top-left red checkmark on `fashionshop_select_on.png`, colorant icon when dyed. */
  private renderClosetCell(it: ClosetInventoryItem, worn: boolean): string {
    const url = this.dpUrl(it.itemCode);
    const part = url.replace(/dp\.png$/, '0_0.png');
    const label = itemName({ itemCode: it.itemCode }) || SLOT_LABELS[itemSlot(it.itemCode)] || it.itemCode;
    return `
      <button class="lp-closet-tile" type="button" data-code="${esc(it.itemCode)}" data-item="${esc(it.itemCode)}" data-active="${worn}" aria-pressed="${worn}" aria-label="${esc(label)}">
        <img class="lp-closet-dp" src="${esc(url)}" alt="" loading="lazy" onerror="this.onerror=()=>this.remove();this.src='${esc(part)}'" />
        ${it.dyeType > 0 ? '<img class="lp-closet-dye-ic" src="/ui_assets/UIImage_hd/closet_dpitem_colorinfo_icon.png" alt="Colored" />' : ''}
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
    if (this.mode === 'fashion' && this.container.querySelector('#fashion-grid-host')) {
      this.draw();
      return;
    }
    keepFocus(this.container, () => this.draw());
  }

  private draw(): void {
    if (!this.container) return;
    this.stopStylingLoop();
    this.shopObserver?.disconnect();
    this.shopObserver = null;
    const prevMode = document.body.dataset.studioMode;
    document.body.dataset.studioMode = this.mode;
    if (prevMode !== this.mode) this.cb.onModeChange?.(this.mode);

    const noticeHtml = this.notice
      ? `<div class="sb-notice" data-kind="${this.notice.kind}">${esc(this.notice.text)}</div>`
      : '';

    if (this.mode === 'create') {
      this.renderCreation(noticeHtml);
      return;
    }

    if (this.mode === 'closet') {
      this.renderClosetScreen(noticeHtml);
      return;
    }

    if (this.mode === 'fashion') {
      this.renderFashionScreen(noticeHtml);
      return;
    }

    // My Colorants (opened from Closet pill or MENU)
    const bodyHtml = this.renderDyeBody();

    this.container.innerHTML = `
      <div class="sb-studio-layout">
        <div class="sb-stage-hud">
          ${backButton('sb-studio-back', this.returnToCloset ? 'Closet' : 'Back', this.returnToCloset ? '' : 'lp-phone-only')}
          <div class="sb-stage-controls">
            <button id="sb-ctrl-flip" class="lp-top" type="button" aria-label="Rotate">${icon('myroom_ic_random')}</button>
            <button id="sb-ctrl-anim" class="lp-top" type="button" data-active="${this.animation === 'walk'}">Action</button>
          </div>
        </div>
        <aside class="sb-studio-panel">
          <div class="sb-panel-top lp-substudio-head">
            <button id="sb-substudio-closet" class="lp-substudio-back" type="button" aria-label="Closet">‹ Closet</button>
            <strong>My Colorants</strong>
            <span></span>
          </div>
          ${noticeHtml}
          <div class="sb-studio-scroll" data-keep="${esc(this.mode)}">${bodyHtml}</div>
        </aside>
      </div>
    `;

    this.bindStageControls();
    this.container.querySelector('#sb-substudio-closet')?.addEventListener('click', () => {
      void this.confirmLeave().then((ok) => {
        if (ok) void this.switchStudioTab('closet', false);
      });
    });
    this.bindDyeEvents();
  }

  /** 1:1 `Closet.plist` screen: stage top bar, Add styling, description strip, Closet/Makeup/Styling tabs, sub-categories, 4-col grid, footer. */
  private renderClosetScreen(noticeHtml: string): void {
    if (!this.container) return;
    const descript = this.selectedDescript || CLOSET_DEFAULT_DESCRIPT[this.majorTab];
    const majorTabs: ReadonlyArray<{ id: ClosetMajorTab; label: string }> = [
      { id: 'closet', label: 'Closet' },
      { id: 'makeup', label: 'Makeup' },
      { id: 'styling', label: 'Styling' },
    ];

    let subBarHtml = '';
    let bodyHtml = '';
    if (this.majorTab === 'closet') {
      const subs = closetSubTabs(this.isAnimal);
      subBarHtml = `
        <div class="lp-closet-cats" role="tablist" aria-label="Closet Categories">
          ${subs
            .map((t) => {
              const on = this.closetSub === t.id;
              return `<button class="lp-closet-cat" type="button" role="tab" aria-selected="${on}" data-closet-sub="${t.id}" data-active="${on}" aria-label="${esc(t.label)}" title="${esc(t.label)}"><img src="/ui_assets/UIImage_hd/${on ? t.on : t.off}" alt="" /></button>`;
            })
            .join('')}
        </div>`;
      bodyHtml = this.renderClosetGrid();
    } else if (this.majorTab === 'makeup') {
      const subs = makeupSubTabs(this.isAnimal);
      subBarHtml = `
        <div class="lp-closet-cats" role="tablist" aria-label="Makeup Categories">
          ${subs
            .map((t) => {
              const on = this.makeupSub === t.id;
              return `<button class="lp-closet-cat" type="button" role="tab" aria-selected="${on}" data-makeup-sub="${t.id}" data-active="${on}" aria-label="${esc(t.label)}" title="${esc(t.label)}"><img src="/ui_assets/UIImage_hd/${on ? t.on : t.off}" alt="" /></button>`;
            })
            .join('')}
        </div>`;
      bodyHtml = this.renderMakeupGrid();
    } else {
      const used = this.styleSlots?.usedSlotCount ?? 0;
      const total = this.styleSlots?.totalSlotCount ?? 0;
      const sorts: ReadonlyArray<{ id: StylingSortMode; label: string }> = [
        { id: 'newest', label: 'Newest' },
        { id: 'oldest', label: 'Oldest' },
        { id: 'favorite', label: 'Favorites' },
      ];
      subBarHtml = `
        <div class="lp-styling-sortbar">
          <div class="lp-styling-sorts">
            ${sorts
              .map(
                (s) =>
                  `<button class="lp-styling-sort" type="button" data-style-sort="${s.id}" data-active="${this.stylingSort === s.id}">${s.label}</button>`,
              )
              .join('')}
          </div>
          <span class="lp-styling-count">${used}/${total}</span>
        </div>`;
      bodyHtml = this.renderStylingBody();
    }

    this.container.innerHTML = `
      <div class="sb-studio-layout lp-closet-layout">
        <div class="sb-stage-hud lp-closet-stage-hud">
          <div class="lp-closet-top-bar">
            ${backButton('sb-studio-back', 'Back', 'lp-phone-only')}
            <div class="lp-closet-top-actions">
              <button id="closet-btn-color" class="lp-closet-pill lp-closet-pill-pink" type="button">My Colorants</button>
              <button id="closet-btn-shop" class="lp-closet-pill lp-closet-pill-blue" type="button">SHOP</button>
            </div>
          </div>
          <div class="lp-closet-stage-bottom">
            <div class="sb-stage-controls lp-desk-only">
              <button id="sb-ctrl-flip" class="lp-top" type="button" aria-label="Rotate">${icon('myroom_ic_random')}</button>
              <button id="sb-ctrl-anim" class="lp-top" type="button" data-active="${this.animation === 'walk'}">Action</button>
            </div>
            <button id="closet-btn-add-styling" class="lp-closet-add-styling" type="button">Add styling</button>
          </div>
        </div>
        <aside class="sb-studio-panel lp-closet-panel">
          <div id="closet-descript" class="lp-closet-descript">${esc(descript)}</div>
          <div class="lp-closet-majortabs" role="tablist" aria-label="Closet Tabs">
            ${majorTabs
              .map(
                (t) =>
                  `<button class="lp-closet-majortab" type="button" role="tab" aria-selected="${this.majorTab === t.id}" data-major-tab="${t.id}" data-active="${this.majorTab === t.id}">${t.label}</button>`,
              )
              .join('')}
          </div>
          ${subBarHtml}
          ${noticeHtml}
          <div class="lp-vscroll-wrap lp-closet-scroll-wrap">
            <div class="sb-studio-scroll lp-closet-scroll" data-keep="closet-${this.majorTab}-${this.majorTab === 'closet' ? this.closetSub : this.makeupSub}">${bodyHtml}</div>
            ${vscrollChromeHtml('Scroll Closet')}
          </div>
          <div class="sb-panel-footer lp-closet-footer">
            ${
              this.majorTab === 'closet'
                ? '<button id="closet-btn-recycle" class="lp-closet-icon-btn" type="button" aria-label="Recycle"><img src="/ui_assets/UIImage_hd/common_btn_recycle.png" alt="" /></button>'
                : '<span></span>'
            }
            <button id="sb-btn-save-outfit" class="lp-closet-save" type="button" ${this.busy ? 'disabled' : ''}>
              SAVE
            </button>
            <button id="closet-btn-reset" class="lp-closet-icon-btn" type="button" aria-label="Reset" title="Reset"><img src="/ui_assets/UIImage_hd/common_btn_reset.png" alt="" /></button>
          </div>
        </aside>
      </div>
    `;

    this.bindStageControls();
    this.bindClosetScreenEvents();
  }

  private renderClosetGrid(): string {
    const items =
      this.closetSub === 'WEARING'
        ? this.wearingClosetSnapshot
        : filterClosetItems(this.closetItems, this.closetSub, this.isAnimal);
    const fillers = closetFillerCount(items.length);
    return `
      <div class="lp-closet-grid">
        ${items.map((it) => this.renderClosetCell(it, this.equippedCodes.includes(it.itemCode))).join('')}
        ${Array.from(
          { length: fillers },
          () =>
            '<button class="lp-closet-tile lp-closet-blank" type="button" data-closet-shop-blank aria-label="SHOP"><img src="/ui_assets/UIImage_hd/common_deco_blank.png" alt="" /></button>',
        ).join('')}
      </div>
    `;
  }

  private renderMakeupGrid(): string {
    const allOwned = filterMakeupItems(this.closetItems, 'ALL', this.isAnimal);
    if (allOwned.length === 0) {
      return `<div class="lp-closet-empty-makeup"><p>${esc(MAKEUP_EMPTY_TEXT).replace(/\n/g, '<br />')}</p></div>`;
    }
    const items =
      this.makeupSub === 'WEARING'
        ? this.wearingMakeupSnapshot
        : filterMakeupItems(this.closetItems, this.makeupSub, this.isAnimal);
    const fillers = closetFillerCount(items.length);
    return `
      <div class="lp-closet-grid">
        ${items.map((it) => this.renderClosetCell(it, this.equippedCodes.includes(it.itemCode))).join('')}
        ${Array.from({ length: fillers }, () => '<div class="lp-closet-tile lp-closet-blank-plain" aria-hidden="true"></div>').join('')}
      </div>
    `;
  }

  /**
   * 1:1 `Closet_StylingCell.plist` + `NaClosetStylingCell::Init` (0x2046520) / `InitAvatar` (0x20414f4):
   * 4-column `80×189` pt cells rendering the player's actual live avatar wearing each saved styling
   * (with `basicFaceCodes` fallback, dyes, skin tone, `shop_idle` pose, facing dir 3), plus usable blank
   * and unlockable/locked slots padded to multiples of 4.
   */
  private renderStylingBody(): string {
    const info = this.styleSlots;
    const rows = sortStyleSlots(info?.styleSlotResponses ?? [], this.stylingSort);
    const cells = stylingGridCells(rows, info?.totalSlotCount ?? rows.length, info?.maxSlotCount ?? rows.length);
    const canReplace = (slot: StyleSlot): boolean =>
      this.activeSlotId === slot.slotId &&
      outfitsDiffer(
        this.equippedCodes,
        slot.styleSlotItems.map((i) => i.itemCode),
      );
    return `
      <div class="lp-styling-grid">
        ${cells
          .map((cell) => {
            if (cell.kind === 'saved') {
              const s = cell.slot;
              const on = this.activeSlotId === s.slotId;
              const replace = canReplace(s);
              return `
                <article class="lp-style-cell" data-kind="saved" data-active="${on}">
                  <button class="lp-style-apply" type="button" data-apply-slot="${s.slotId}" aria-label="${esc(s.styleName)}">
                    <span class="lp-style-clip">
                      <canvas class="lp-style-canvas" data-style-canvas="${s.slotId}"></canvas>
                    </span>
                  </button>
                  <button class="lp-style-fav" type="button" data-fav-slot="${s.slotId}" aria-pressed="${s.bookmarkYn}" aria-label="Favorite">
                    <img src="/ui_assets/UIImage_hd/closet_styling_icon_fav_${s.bookmarkYn ? 'on' : 'off'}.png" alt="" />
                  </button>
                  <button class="lp-style-del" type="button" data-del-slot="${s.slotId}" aria-label="Delete">
                    <img src="/ui_assets/UIImage_hd/closet_styling_icon_del.png" alt="" />
                  </button>
                  ${
                    replace
                      ? `<button class="lp-style-action lp-style-replace" type="button" data-replace-slot="${s.slotId}">Replace</button>`
                      : `<span class="lp-style-name">${esc(s.styleName)}</span>`
                  }
                </article>`;
            }
            if (cell.kind === 'blank') {
              return `
                <button class="lp-style-cell lp-style-empty" type="button" data-style-blank aria-label="Add styling">
                  <img class="lp-style-placeholder" src="/ui_assets/UIImage_hd/closet_styling_blank.png" alt="" />
                </button>`;
            }
            if (cell.kind === 'unlock') {
              return `
                <article class="lp-style-cell lp-style-locked">
                  <img class="lp-style-placeholder" src="/ui_assets/UIImage_hd/closet_styling_lock.png" alt="" />
                  <button class="lp-style-action lp-style-unlock" type="button" data-style-unlock ${this.busy ? 'disabled' : ''}>Unlock</button>
                </article>`;
            }
            return `
              <div class="lp-style-cell lp-style-locked" aria-hidden="true">
                <img class="lp-style-placeholder" src="/ui_assets/UIImage_hd/closet_styling_lock2.png" alt="" />
              </div>`;
          })
          .join('')}
      </div>
    `;
  }

  /**
   * Drives all visible Styling tab avatar preview canvases through a single shared `AvatarEngine`
   * (`NaClosetStylingCell::Init` 0x2046520: scale 0.86 human / 0.92 animal, state 290 `shop_idle`, dir 3).
   */
  private startStylingPreviews(): void {
    const root = this.container;
    if (!root || this.mode !== 'closet' || this.majorTab !== 'styling' || !this.avatar) return;
    const byId = new Map((this.styleSlots?.styleSlotResponses ?? []).map((s) => [s.slotId, s]));
    const animal = this.isAnimal;
    const skin = skinNumber(this.avatar.skin);
    const gender = this.avatar.gender;

    if (!this.stylingEngine) {
      this.stylingEngine = new AvatarEngine();
    }
    const engine = this.stylingEngine;
    engine.setCdnHost(this.cb.cdnHost());

    const entries: Array<{ canvas: HTMLCanvasElement; appearance: AvatarAppearance; clock: ClipClock }> = [];
    root.querySelectorAll<HTMLCanvasElement>('canvas[data-style-canvas]').forEach((canvas) => {
      const slot = byId.get(Number(canvas.dataset.styleCanvas));
      if (!slot) return;
      const appearance: AvatarAppearance = {
        animal,
        skin,
        items: buildStylingAvatarItems(slot, this.basicFaceCodes, gender),
        facingRight: false, // [S] `NaClosetStylingCell::InitAvatar` (0x20414f4): state 290, dir 3 (front-left)
        animation: 'shop_idle',
      };
      engine.setAppearance(appearance);
      entries.push({ canvas, appearance, clock: new ClipClock() });
    });
    if (entries.length === 0) return;

    const epoch = ++this.stylingRenderEpoch;
    const avatarFactor = animal ? 0.46 : 0.43; // [S] 0.92 / 2 and 0.86 / 2 in pt-scaled canvas coords
    const tick = (now: number) => {
      if (epoch !== this.stylingRenderEpoch || !entries.some((e) => e.canvas.isConnected)) {
        this.stylingRafId = 0;
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const entry of entries) {
        const { canvas, appearance, clock } = entry;
        if (!canvas.isConnected) continue;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || rect.bottom < 0 || rect.top > window.innerHeight) continue;
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.clearRect(0, 0, w, h);
        // `Closet_StylingCell.plist`: cell is 80×189 pt, `L_AVATAR` bottom at 143.25 pt from top.
        const pt = w / 80;
        appearance.animationStart = clock.sync(engine.activeClipKey(appearance), now);
        engine.setAppearance(appearance);
        engine.draw(ctx, now, w / 2, 143.25 * pt, avatarFactor * pt);
      }
      this.stylingRafId = requestAnimationFrame(tick);
    };
    this.stylingRafId = requestAnimationFrame(tick);
  }

  private async openShopSheet(): Promise<void> {
    // [S] `NaClosetLayer::CButtonHandler` #18 & `OnGoShop` (0x2064f38): choose destination, confirm leave if unsaved.
    const pick = await choose('', ['Fashion', 'Gacha', 'Face Shop']);
    if (pick < 0) return;
    if (!(await this.confirmLeave())) return;
    if (pick === 0) void this.switchStudioTab('fashion', true);
    else if (pick === 1) this.cb.onOpenGacha();
    else if (pick === 2) this.cb.onOpenFaceShop();
  }

  private async handleReplaceStyling(slot: StyleSlot): Promise<void> {
    if (!(await ask('Overwrite this styling with your current outfit?', 'OK', 'CANCEL'))) return;
    const chosen = await promptText('Replace', 'Name your own styling!', slot.styleName, 'Save', 40);
    if (chosen === null) return;
    const styleName = chosen || slot.styleName;
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const seqByCode = new Map(this.closetItems.map((it) => [it.itemCode, parseInt(it.invenSeq, 10)]));
      const items = this.equippedCodes
        .filter((itemCode) => !NATIVE_BASE_CODES.has(itemCode))
        .map((itemCode) => ({ itemCode, inventorySeq: seqByCode.get(itemCode) ?? 0 }));
      await modifyStyleSlot(slot.slotId, styleName, items);
      soundEngine.playSfx('save');
      this.styleSlots = await fetchStyleSlots();
      this.notice = { kind: 'ok', text: 'Saved.' };
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async handleUnlockStylingSlot(): Promise<void> {
    const info = this.styleSlots;
    if (!info || info.totalSlotCount >= info.maxSlotCount) return;
    const unitLabel = info.coinUnit === 'CASH' ? 'Cash' : 'Gems';
    if (!(await ask(`Unlock 1 styling slot for ${info.price.toLocaleString()} ${unitLabel}?`, 'OK', 'CANCEL'))) return;
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const res = await purchaseStyleSlot(info.coinUnit, info.price);
      soundEngine.playSfx('save');
      this.styleSlots = await fetchStyleSlots();
      if (typeof res.balance === 'number' && info.coinUnit === 'GEM') {
        this.gems = res.balance;
        this.cb.onBalanceChange(res.balance);
      } else {
        this.cb.onPurchase();
      }
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async handleAddStyling(): Promise<void> {
    if (!this.styleSlots) {
      await this.ensureStyleSlots();
    }
    const defaultName = `Styling ${(this.styleSlots?.usedSlotCount ?? 0) + 1}`;
    const chosen = await promptText('Add styling', 'Name your own styling!', defaultName, 'Save', 40);
    if (chosen === null) return;
    const styleName = chosen || defaultName;
    this.busy = true;
    this.notice = null;
    this.render();
    try {
      const seqByCode = new Map(this.closetItems.map((it) => [it.itemCode, parseInt(it.invenSeq, 10)]));
      const items = this.equippedCodes
        .filter((itemCode) => !NATIVE_BASE_CODES.has(itemCode))
        .map((itemCode) => ({
          itemCode,
          inventorySeq: seqByCode.get(itemCode) ?? 0,
        }));
      await saveStyleSlot(styleName, items);
      soundEngine.playSfx('save');
      this.styleSlots = await fetchStyleSlots();
      this.notice = { kind: 'ok', text: 'Saved.' };
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private updateDescriptForCode(code: string | null): void {
    if (!code) {
      this.selectedDescript = '';
      const el = this.container?.querySelector<HTMLElement>('#closet-descript');
      if (el) el.textContent = CLOSET_DEFAULT_DESCRIPT[this.majorTab];
      return;
    }
    const known = itemName({ itemCode: code });
    if (known) {
      this.selectedDescript = known;
      const el = this.container?.querySelector<HTMLElement>('#closet-descript');
      if (el) el.textContent = known;
      return;
    }
    if (typeof fetch !== 'function') return;
    void loadItemNames([code])
      .then(() => {
        if (!this.equippedCodes.includes(code)) return;
        const resolved = itemName({ itemCode: code });
        if (!resolved) return;
        this.selectedDescript = resolved;
        const el = this.container?.querySelector<HTMLElement>('#closet-descript');
        if (el) el.textContent = resolved;
      })
      .catch(() => undefined);
  }

  private bindClosetScreenEvents(): void {
    const root = this.container;
    if (!root) return;

    root.querySelector('#closet-btn-color')?.addEventListener('click', () => {
      void this.confirmLeave().then((ok) => {
        if (ok) void this.switchStudioTab('dye', true);
      });
    });
    root.querySelector('#closet-btn-shop')?.addEventListener('click', () => {
      void this.openShopSheet();
    });
    root.querySelector('#closet-btn-add-styling')?.addEventListener('click', () => {
      void this.handleAddStyling();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-major-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = b.dataset.majorTab as ClosetMajorTab | undefined;
        if (!next || next === this.majorTab) return;
        this.majorTab = next;
        this.selectedDescript = '';
        this.notice = null;
        if (next === 'closet' && this.closetSub === 'WEARING') this.refreshWearingSnapshots();
        if (next === 'makeup' && this.makeupSub === 'WEARING') this.refreshWearingSnapshots();
        if (next === 'styling') void this.ensureStyleSlots();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-closet-sub]').forEach((b) => {
      b.addEventListener('click', () => {
        const sub = b.dataset.closetSub as ClosetSubTab | undefined;
        if (!sub) return;
        this.closetSub = sub;
        if (sub === 'WEARING') this.refreshWearingSnapshots();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-makeup-sub]').forEach((b) => {
      b.addEventListener('click', () => {
        const sub = b.dataset.makeupSub as MakeupSubTab | undefined;
        if (!sub) return;
        this.makeupSub = sub;
        if (sub === 'WEARING') this.refreshWearingSnapshots();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-style-sort]').forEach((b) => {
      b.addEventListener('click', () => {
        const sort = b.dataset.styleSort as StylingSortMode | undefined;
        if (!sort) return;
        this.stylingSort = sort;
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-closet-shop-blank]').forEach((b) => {
      b.addEventListener('click', () => {
        void this.openShopSheet();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) => {
      b.addEventListener('click', async () => {
        const code = b.dataset.code;
        if (!code) return;
        const wasWorn = this.equippedCodes.includes(code);
        await this.learn([code, ...this.equippedCodes]);
        this.equippedCodes = toggleClosetEquip(code, this.equippedCodes, this.places, this.basicFaceCodes);
        this.updateDescriptForCode(wasWorn ? null : code);
        this.triggerActionPreview();
        this.emitAppearance();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-apply-slot]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.dataset.applySlot);
        const slot = this.styleSlots?.styleSlotResponses.find((s) => s.slotId === id);
        if (!slot) return;
        this.activeSlotId = slot.slotId;
        const usedFace = new Set(slot.styleSlotItems.map((i) => itemSlot(i.itemCode)));
        const fallbackFace = this.basicFaceCodes.filter((c) => !usedFace.has(itemSlot(c)));
        this.equippedCodes = [...fallbackFace, ...slot.styleSlotItems.map((i) => i.itemCode)];
        for (const it of slot.styleSlotItems) {
          if (it.colorAndTransparencies && it.colorAndTransparencies.length > 0) {
            this.itemDyes.set(it.itemCode, it.colorAndTransparencies);
          }
        }
        this.refreshWearingSnapshots();
        this.selectedDescript = slot.styleName;
        this.notice = null;
        this.triggerActionPreview();
        this.emitAppearance();
        this.render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-fav-slot]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.dataset.favSlot);
        this.busy = true;
        this.render();
        try {
          await bookmarkStyleSlot(id);
          this.styleSlots = await fetchStyleSlots();
        } catch (err) {
          this.notice = { kind: 'err', text: errorText(err) };
        } finally {
          this.busy = false;
          this.render();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-del-slot]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.dataset.delSlot);
        if (!(await ask('Delete this styling?', 'OK', 'CANCEL'))) return;
        this.busy = true;
        this.render();
        try {
          await deleteStyleSlot(id);
          if (this.activeSlotId === id) this.activeSlotId = null;
          this.styleSlots = await fetchStyleSlots();
          this.notice = null;
        } catch (err) {
          this.notice = { kind: 'err', text: errorText(err) };
        } finally {
          this.busy = false;
          this.render();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-replace-slot]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.dataset.replaceSlot);
        const slot = this.styleSlots?.styleSlotResponses.find((s) => s.slotId === id);
        if (slot) void this.handleReplaceStyling(slot);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-style-blank]').forEach((b) => {
      b.addEventListener('click', () => void this.handleAddStyling());
    });

    root.querySelectorAll<HTMLButtonElement>('[data-style-unlock]').forEach((b) => {
      b.addEventListener('click', () => void this.handleUnlockStylingSlot());
    });

    root.querySelector('#closet-btn-recycle')?.addEventListener('click', () => {
      void this.confirmLeave().then((ok) => {
        if (ok) this.cb.onRecycle();
      });
    });
    root.querySelector('#closet-btn-reset')?.addEventListener('click', () => void this.handleClosetReset());
    root.querySelector('#sb-btn-save-outfit')?.addEventListener('click', () => {
      void this.handleSaveOutfit();
    });
    const closetWrap = root.querySelector<HTMLElement>('.lp-closet-scroll-wrap');
    const closetScroll = root.querySelector<HTMLElement>('.lp-closet-scroll');
    if (closetWrap && closetScroll) bindVScroll(closetWrap, closetScroll);
    if (this.majorTab === 'styling') this.startStylingPreviews();
  }

  private renderCreation(noticeHtml: string): void {
    if (!this.container) return;
    const cat = this.creationCatalog?.[this.createSex];
    const sets: CreationSetItem[] = cat?.SET?.items ?? [];
    // The original's order; a category only the server's catalogue knows comes last.
    const order = ['SET', 'EYE', 'BROW', 'FACE', 'NOSE', 'MOUTH', 'EAR', 'TAIL', 'FHAIR', 'ETC', 'DRESS'];
    const part = (key: string) => (key === 'SET' || key === 'DRESS' ? key : key.slice(1));
    const place = (key: string) => (order.indexOf(part(key)) + order.length + 1) % (order.length + 1);
    const catTabs = Object.keys(cat ?? {}).sort((a, b) => place(a) - place(b));

    let gridHtml = '';
    if (this.createTab === 'SET') {
      gridHtml = sets
        .map(
          (s, idx) => `
          <button class="sb-set-btn" data-set-idx="${idx}">
            <span class="sb-set-name">${esc(s.name)}</span>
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
            <button id="sb-ctrl-flip" class="lp-top" type="button" aria-label="Rotate">${icon('myroom_ic_random')}</button>
            <button id="sb-ctrl-anim" class="lp-top" type="button" data-active="${this.animation === 'walk'}">Action</button>
          </div>
        </div>
        <aside class="sb-studio-panel">
          <div class="sb-panel-top">
            <div class="sb-create-header">
              <h2>Select an avatar type.</h2>
              <div class="sb-sex-row">
                <button class="lp-btn lp-btn-sm ${this.createSex === 'F' ? 'lp-btn-coral' : 'lp-btn-white'}" data-sex="F">Female</button>
                <button class="lp-btn lp-btn-sm ${this.createSex === 'M' ? 'lp-btn-blue' : 'lp-btn-white'}" data-sex="M">Male</button>
                <button class="lp-btn lp-btn-sm ${this.createSex === 'A' ? 'lp-btn-green' : 'lp-btn-white'}" data-sex="A">Animal</button>
              </div>
            </div>
          </div>
          ${noticeHtml}
          <div class="sb-studio-scroll" data-keep="create">
            <div class="sb-field">
              <label for="sb-create-name">Avatar Name</label>
              <input id="sb-create-name" class="sb-input" type="text" maxlength="20" value="${esc(this.createName)}" placeholder="Enter Avatar Name" />
            </div>
            ${
              this.createSex !== 'A'
                ? `<div class="sb-field"><label>Skin</label>${this.renderSkinSwatches(this.createSkin, 'data-create-skin')}</div>`
                : ''
            }
            <div class="sb-cat-strip" data-keep="cats">
              ${catTabs
                .map(
                  (t) =>
                    `<button class="sb-cat-btn" data-create-tab="${esc(t)}" data-active="${this.createTab === t}">${esc(PART_LABELS[part(t)] ?? part(t))}</button>`,
                )
                .join('')}
            </div>
            <div class="${this.createTab === 'SET' ? 'sb-set-grid' : 'sb-item-grid'}">
              ${gridHtml || '<p class="sb-empty">Loading</p>'}
            </div>
          </div>
          <div class="sb-panel-footer">
            <button id="sb-btn-create-submit" class="lp-btn lp-btn-green" ${this.busy ? 'disabled' : ''}>
              CREATE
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
      b.addEventListener('click', async () => {
        const code = b.dataset.code;
        if (!code) return;
        await this.learn([code, ...this.createSelected]);
        this.createSelected = equip(code, this.createSelected, this.places);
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
      this.notice = { kind: 'err', text: "Your avatar's not complete without a cool name to match!" };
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
      syncShopSession(created.avatarId, created.gender);
      this.cb.onAvatarCreated(created.avatarId, created.name);
      await this.loadClosetAndAvatar();
      this.notice = { kind: 'ok', text: 'Avatar Created!' };
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /** After a sale: what is left in the closet. */
  async refreshCloset(): Promise<void> {
    await this.loadClosetAndAvatar();
    this.render();
  }

  private async handleSaveOutfit(): Promise<void> {
    if (await this.saveOutfit(false)) this.cb.onSaved();
  }

  private async saveOutfit(fromBuy: boolean): Promise<boolean> {
    if (!fromBuy) {
      this.busy = true;
      this.notice = null;
      this.render();
    }
    try {
      const seqByCode = new Map(this.closetItems.map((it) => [it.itemCode, parseInt(it.invenSeq, 10)]));
      const payload = this.equippedCodes
        .filter((itemCode) => !NATIVE_BASE_CODES.has(itemCode))
        .map((itemCode) => {
          const seq = seqByCode.get(itemCode);
          return Number.isFinite(seq) ? { itemCode, invenSeq: seq } : { itemCode };
        });
      const updated = await saveAvatarOutfit(payload);
      soundEngine.playSfx('save');
      this.avatar = updated;
      this.equippedCodes = this.savedAvatarCodes();
      this.refreshWearingSnapshots();
      if (!fromBuy) this.notice = null;
      this.emitAppearance();
      return true;
    } catch (err) {
      this.notice = { kind: 'err', text: errorText(err) };
      return false;
    } finally {
      if (!fromBuy) {
        this.busy = false;
        this.render();
      }
    }
  }

  private renderDyeBody(): string {
    return `
      <div class="sb-field">
        <label>Colorant Base Items</label>
        <div class="sb-item-grid">
          ${
            this.dyeBaseItems.length > 0
              ? this.dyeBaseItems
                  .map((b) =>
                    this.renderItemTile(b.itemCode, this.selectedBaseSeq === b.invenSeq),
                  )
                  .join('')
              : '<p class="sb-empty">Empty</p>'
          }
        </div>
      </div>
      <div class="sb-field">
        <label>Color</label>
        <div class="sb-btn-row">
          <button class="lp-btn lp-btn-sm ${this.dyeLayers[0] ? 'lp-btn-coral' : 'lp-btn-white'}" id="sb-dye-l1">Color 1</button>
          <button class="lp-btn lp-btn-sm ${this.dyeLayers[1] ? 'lp-btn-blue' : 'lp-btn-white'}" id="sb-dye-l2">Color 2</button>
        </div>
        <div class="sb-inline-form">
          <input id="sb-dye-color" type="color" value="${esc(this.dyeCustomColor)}" />
          <input id="sb-dye-alpha" type="range" min="0" max="100" value="${this.dyeTransparency}" />
          <span class="sb-hint">Transparency ${this.dyeTransparency}%</span>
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
        <label>Color Shop</label>
        <div class="sb-slot-list">
          ${this.dyeShop
            .slice(0, 10)
            .map(
              (d) => `
              <div class="sb-slot-row">
                <div>
                  <strong>${esc(d.itemName)}</strong>
                  <span class="sb-hint">${d.price.toLocaleString()} ${d.coinUnit === 'GEM' ? 'Gems' : 'Cash'}${d.count > 0 ? ` · X${d.count}` : ''}</span>
                </div>
                <div class="sb-slot-actions">
                  <button class="lp-btn lp-btn-green lp-btn-sm" data-buy-dye="${d.itemNo}" data-dye-price="${d.price}">BUY</button>
                  ${
                    d.count > 0
                      ? `<button class="lp-btn lp-btn-blue lp-btn-sm" data-use-dye="${d.itemNo}" data-dye-kind="${d.dyeItemType}">Color</button>`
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
      const label = alphaEl.nextElementSibling;
      if (label) label.textContent = `Transparency ${this.dyeTransparency}%`; // a re-render would drop the drag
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
          this.notice = { kind: 'ok', text: 'Purchase Complete!' };
          await this.loadDye(true);
          this.emitAppearance();
          this.render();
        } catch (err) {
          this.notice = { kind: 'err', text: errorText(err) };
          this.busy = false;
          this.render();
        }
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-use-dye]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!this.selectedBaseSeq) {
          this.notice = { kind: 'err', text: 'Select a colorant base item to apply in Preview!' };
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
          await this.loadClosetAndAvatar();
          this.notice = { kind: 'ok', text: 'What a great new color!' };
          await this.loadDye(true);
          this.emitAppearance();
          this.render();
        } catch (err) {
          this.notice = { kind: 'err', text: errorText(err) };
          this.busy = false;
          this.render();
        }
      });
    });
  }

  private bindStageControls(): void {
    this.container?.querySelector('#sb-studio-back')?.addEventListener('click', () => {
      void this.confirmLeave().then((ok) => {
        if (!ok) return;
        if (this.returnToCloset && this.mode !== 'closet') {
          void this.switchStudioTab('closet', false);
        } else {
          this.cb.onBack();
        }
      });
    });
    this.container?.querySelector('#sb-ctrl-flip')?.addEventListener('click', () => this.toggleFacing());
    this.container?.querySelector('#sb-ctrl-anim')?.addEventListener('click', () => this.toggleAnimation());
  }
}
