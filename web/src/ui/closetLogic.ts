/**
 * 1:1 clean-room Closet / Makeup / Wearing / Styling category, filter, sort, and equip logic.
 * Static-confirmed [S] against libgame.so (`NaClosetLayer::SetItemList` 0x2045a64, `SetEquipList` 0x204482c,
 * `SetFaceEquipList` 0x2044af8, `SelectItem` 0x206c6cc, `DefaultAvatarDescript` 0x1ff0348,
 * `CButtonHandler` 0x2078b80) and `Closet.plist` / `ClosetCell.plist`.
 */

import { BASE_HEAD_ITEM, NATIVE_BASE_CODES } from '../avatar/colors';
import type { AvatarRenderItem } from '../avatar/avatarRenderer';
import { equip, type Places } from '../avatar/equip';
import { itemSlot } from '../avatar/itemcode';
import type { ClosetInventoryItem, StyleSlot } from '../net/avatarApi';

/** [S] `arts_strings.ast` 10056: `NaClosetLayer::ShowSaveAvatarMessageBox` (0x1fef59c) & `NaFashionShopLayer::keyBackClicked` (0x169cf30). */
export const UNSAVED_LEAVE_MESSAGE = 'Changes have not been\nsaved. Continue?';

export type ClosetMajorTab = 'closet' | 'makeup' | 'styling';
export type ClosetSubTab = 'ALL' | 'HAIR' | 'DRESS' | 'TOP' | 'BOTTOM' | 'SHOES' | 'ACC' | 'WEARING';
export type MakeupSubTab = 'ALL' | 'HE' | 'EB' | 'EY' | 'NO' | 'MO' | 'WEARING';
export type StylingSortMode = 'newest' | 'oldest' | 'favorite';

export interface SubTabIcon {
  id: string;
  label: string;
  off: string;
  on: string;
}

/** [S] `NaClosetLayer::DefaultAvatarDescript` 0x1ff0348 (strings 2011, 1220, 2413). */
export const CLOSET_DEFAULT_DESCRIPT: Readonly<Record<ClosetMajorTab, string>> = {
  closet: 'Dress yourself in all new styles',
  makeup: 'Special makeup for a special day!',
  styling: 'Show off your best styling!',
};

/** [S] `NaFashionShopLayer` `TX_DESCRIPT` #23 default copy (`arts_strings.ast` 2011). */
export const FASHION_DEFAULT_DESCRIPT = 'Dress yourself in all new styles';

/** [S] `Closet.plist` `TX_NOITEM` #1014 (string 1172). */
export const MAKEUP_EMPTY_TEXT =
  "Look out for makeup items\nfrom new Gacha or special events\nand change your avatar's face.";

/** [S] `NaClosetLayer::CButtonHandler` 0x2078b80 case 991 (strings 1117, 1116, 1208, 2437). */
export const CLOSET_RESET_OPTIONS: Readonly<Record<ClosetMajorTab, readonly [string, string]>> = {
  closet: ['Restore last saved version', 'Remove all hair and clothes'],
  makeup: ['Restore last saved version', "your avatar's original face"],
  styling: ['Restore last saved version', 'Take off all items'],
};

/** [S] `NaFashionShopLayer::CButtonHandler` 0x173f130 case 506 (strings 1117, 1116). */
export const FASHION_RESET_OPTIONS: readonly [string, string] = [
  'Restore last saved version',
  'Remove all hair and clothes',
];

const MAKEUP_SLOTS = new Set(['HE', 'EB', 'EY', 'NO', 'MO']);
const ANIMAL_MAKEUP_SLOTS = new Set(['EY', 'NO', 'MO']);
const CLOSET_SLOTS = new Set(['FA', 'HA', 'TO', 'ON', 'PA', 'SH', 'AH', 'AE', 'FE', 'EA', 'TL']);

export function isMakeupSlot(slot: string): boolean {
  return MAKEUP_SLOTS.has(slot);
}

export function isClosetItemCode(code: string): boolean {
  return CLOSET_SLOTS.has(itemSlot(code));
}

/** 8 sub-category icons of `Closet.plist` `IMG_CATEGORY_01` (`GROUP_MENU_01`). */
export function closetSubTabs(animal: boolean): SubTabIcon[] {
  return [
    { id: 'ALL', label: 'All', off: 'shop_imgtxt_all.png', on: 'shop_imgtxt_all_on.png' },
    animal
      ? {
          id: 'HAIR',
          label: 'Head',
          off: 'fashion_deco_02_deco_animal.png',
          on: 'fashion_deco_02_deco_anima_on.png',
        }
      : { id: 'HAIR', label: 'Hair', off: 'fashion_deco_02.png', on: 'fashion_deco_02_on.png' },
    { id: 'DRESS', label: 'Dress', off: 'fashion_deco_03.png', on: 'fashion_deco_03_on.png' },
    { id: 'TOP', label: 'Tops', off: 'fashion_deco_04.png', on: 'fashion_deco_04_on.png' },
    { id: 'BOTTOM', label: 'Bottoms', off: 'fashion_deco_05.png', on: 'fashion_deco_05_on.png' },
    { id: 'SHOES', label: 'Shoes', off: 'fashion_deco_06.png', on: 'fashion_deco_06_on.png' },
    { id: 'ACC', label: 'Accessories', off: 'fashion_deco_07.png', on: 'fashion_deco_07_on.png' },
    { id: 'WEARING', label: 'Wearing', off: 'fashion_deco_08.png', on: 'fashion_deco_08_on.png' },
  ];
}

/** 6 live category icons of `FashionShop.plist` `IMG_CATEGORY_01` (`NaFashionShopLayer::GetCategoryIdx` 0x16f01f0 [S]). */
export function fashionSubTabs(animal: boolean): SubTabIcon[] {
  return [
    animal
      ? {
          id: 'HAIR',
          label: 'Head',
          off: 'fashion_deco_02_deco_animal.png',
          on: 'fashion_deco_02_deco_anima_on.png',
        }
      : { id: 'HAIR', label: 'Hair', off: 'fashion_deco_02.png', on: 'fashion_deco_02_on.png' },
    { id: 'DRESS', label: 'Dress', off: 'fashion_deco_03.png', on: 'fashion_deco_03_on.png' },
    { id: 'TOPS', label: 'Tops', off: 'fashion_deco_04.png', on: 'fashion_deco_04_on.png' },
    { id: 'BTTM', label: 'Bottoms', off: 'fashion_deco_05.png', on: 'fashion_deco_05_on.png' },
    { id: 'SHOE', label: 'Shoes', off: 'fashion_deco_06.png', on: 'fashion_deco_06_on.png' },
    { id: 'ACC', label: 'Accessories', off: 'fashion_deco_07.png', on: 'fashion_deco_07_on.png' },
  ];
}

/** Sub-category icons of `Closet.plist` `IMG_CATEGORY_02` (`GROUP_MENU_MAN` / `GROUP_MENU_ANIMAL`). */
export function makeupSubTabs(animal: boolean): SubTabIcon[] {
  if (animal) {
    return [
      { id: 'ALL', label: 'All', off: 'shop_imgtxt_all.png', on: 'shop_imgtxt_all_on.png' },
      { id: 'EY', label: 'Eyes', off: 'closet_menutab_aface01_off.png', on: 'closet_menutab_aface01_on.png' },
      { id: 'NO', label: 'Nose', off: 'closet_menutab_aface02_off.png', on: 'closet_menutab_aface02_on.png' },
      { id: 'MO', label: 'Mouth', off: 'closet_menutab_aface03_off.png', on: 'closet_menutab_aface03_on.png' },
      { id: 'WEARING', label: 'Wearing', off: 'closet_menutab_aface04_off.png', on: 'closet_menutab_aface04_on.png' },
    ];
  }
  return [
    { id: 'ALL', label: 'All', off: 'shop_imgtxt_all.png', on: 'shop_imgtxt_all_on.png' },
    { id: 'HE', label: 'Face', off: 'closet_menutab_mface01_off.png', on: 'closet_menutab_mface01_on.png' },
    { id: 'EB', label: 'Eyebrows', off: 'closet_menutab_mface02_off.png', on: 'closet_menutab_mface02_on.png' },
    { id: 'EY', label: 'Eyes', off: 'closet_menutab_mface03_off.png', on: 'closet_menutab_mface03_on.png' },
    { id: 'NO', label: 'Nose', off: 'closet_menutab_mface04_off.png', on: 'closet_menutab_mface04_on.png' },
    { id: 'MO', label: 'Mouth', off: 'closet_menutab_mface05_off.png', on: 'closet_menutab_mface05_on.png' },
    { id: 'WEARING', label: 'Wearing', off: 'closet_menutab_mface06_off.png', on: 'closet_menutab_mface06_on.png' },
  ];
}

/** Exact sort priority of `NaClosetLayer::SetEquipList` 0x204482c [S]. */
export function closetEquipPriority(code: string): number {
  switch (itemSlot(code)) {
    case 'FA':
    case 'HA':
    case 'FE':
    case 'EA':
    case 'TL':
      return 0;
    case 'ON':
      return 1;
    case 'TO':
      return 2;
    case 'PA':
      return 3;
    case 'SH':
      return 4;
    case 'AH':
    case 'AE':
      return 5;
    default:
      return 99;
  }
}

/** Exact sort priority of `NaClosetLayer::SetFaceEquipList` 0x2044af8 [S]. */
export function makeupEquipPriority(code: string): number {
  switch (itemSlot(code)) {
    case 'HE':
      return 0;
    case 'EB':
      return 1;
    case 'EY':
      return 2;
    case 'NO':
      return 3;
    case 'MO':
      return 4;
    default:
      return 99;
  }
}

/** Filters owned closet inventory for a Closet sub-tab (`NaClosetLayer::SetItemList` 0x2045a64 [S]). */
export function filterClosetItems(
  items: readonly ClosetInventoryItem[],
  sub: ClosetSubTab,
  animal: boolean,
): ClosetInventoryItem[] {
  return items.filter((it) => {
    const s = itemSlot(it.itemCode);
    switch (sub) {
      case 'ALL':
        return CLOSET_SLOTS.has(s);
      case 'HAIR':
        return animal ? s === 'FA' || s === 'FE' || s === 'EA' || s === 'TL' : s === 'HA' || s === 'FE';
      case 'DRESS':
        return s === 'ON';
      case 'TOP':
        return s === 'TO';
      case 'BOTTOM':
        return s === 'PA';
      case 'SHOES':
        return s === 'SH';
      case 'ACC':
        return s === 'AH' || s === 'AE';
      case 'WEARING':
        return CLOSET_SLOTS.has(s);
    }
  });
}

/**
 * Builds the Currently Wearing Closet item list in exact `NaClosetLayer::SetEquipList` (0x204482c) order:
 * Hair/Animal Head → Dress → Tops → Bottoms → Shoes → Accessories.
 */
export function buildWearingClosetList(
  equippedCodes: readonly string[],
  inventory: readonly ClosetInventoryItem[],
): ClosetInventoryItem[] {
  const byCode = new Map<string, ClosetInventoryItem>();
  for (const it of inventory) {
    if (!byCode.has(it.itemCode)) byCode.set(it.itemCode, it);
  }
  const seen = new Set<string>();
  const rows: ClosetInventoryItem[] = [];
  for (const code of equippedCodes) {
    if (!isClosetItemCode(code) || seen.has(code)) continue;
    if (NATIVE_BASE_CODES.has(code) && !byCode.has(code)) continue;
    seen.add(code);
    rows.push(
      byCode.get(code) ?? {
        itemCode: code,
        invenSeq: '0',
        count: 1,
        price: 0,
        grade: '',
        dyeType: 0,
      },
    );
  }
  return rows.sort((a, b) => closetEquipPriority(a.itemCode) - closetEquipPriority(b.itemCode));
}

/** Filters owned Makeup items for a Makeup sub-tab (`NaClosetLayer::SetItemList` 0x2045a64 [S]). */
export function filterMakeupItems(
  items: readonly ClosetInventoryItem[],
  sub: MakeupSubTab,
  animal: boolean,
): ClosetInventoryItem[] {
  const allowed = animal ? ANIMAL_MAKEUP_SLOTS : MAKEUP_SLOTS;
  return items.filter((it) => {
    const s = itemSlot(it.itemCode);
    if (!allowed.has(s)) return false;
    return sub === 'ALL' || sub === 'WEARING' || s === sub;
  });
}

/**
 * Builds the Currently Wearing Makeup list in exact `NaClosetLayer::SetFaceEquipList` (0x2044af8) order:
 * Face → Eyebrows → Eyes → Nose → Mouth (owned makeup items only, matching `m_vecSelectItems`).
 */
export function buildWearingMakeupList(
  equippedCodes: readonly string[],
  inventory: readonly ClosetInventoryItem[],
  animal: boolean,
): ClosetInventoryItem[] {
  const allowed = animal ? ANIMAL_MAKEUP_SLOTS : MAKEUP_SLOTS;
  const byCode = new Map<string, ClosetInventoryItem>();
  for (const it of inventory) {
    if (allowed.has(itemSlot(it.itemCode)) && !byCode.has(it.itemCode)) {
      byCode.set(it.itemCode, it);
    }
  }
  const seen = new Set<string>();
  const rows: ClosetInventoryItem[] = [];
  for (const code of equippedCodes) {
    const found = byCode.get(code);
    if (!found || seen.has(code)) continue;
    seen.add(code);
    rows.push(found);
  }
  return rows.sort((a, b) => makeupEquipPriority(a.itemCode) - makeupEquipPriority(b.itemCode));
}

/**
 * Empty SHOP shopping-bag filler tile count (`ClosetCell.plist` / `numberOfCellsInTableView` 0x1feaaa4 [S]):
 * pads up to at least 8 cells (2 rows × 4 columns), or completes the final 4-column row when longer.
 */
export function closetFillerCount(itemCount: number): number {
  if (itemCount < 8) return 8 - itemCount;
  const rem = itemCount % 4;
  return rem === 0 ? 0 : 4 - rem;
}

/**
 * Closet/Makeup tap equip & unequip (`NaClosetLayer::SelectItem` 0x206c6cc [S]):
 * - Unequipping a Makeup part (`HE, EB, EY, NO, MO`) reverts to the avatar's `basicFaceCodes` part of that slot.
 * - Unequipping a Closet piece (including Hair `HA`) removes it; animal head/ears/tail stay on until replaced.
 */
export function toggleClosetEquip(
  code: string,
  worn: readonly string[],
  places: Places,
  basicFaceCodes: readonly string[],
): string[] {
  if (!worn.includes(code)) {
    return equip(code, worn, places);
  }
  const slot = itemSlot(code);
  if (MAKEUP_SLOTS.has(slot)) {
    const basic = basicFaceCodes.find((b) => itemSlot(b) === slot);
    if (basic && basic !== code) {
      return worn.map((c) => (c === code ? basic : c));
    }
    return [...worn];
  }
  if (slot === 'FA' || slot === 'EA' || slot === 'TL') {
    return [...worn];
  }
  return worn.filter((c) => c !== code);
}

/** Resets only Makeup slots back to the avatar's original basic face (`CButtonHandler` #991 string 1208 [S]). */
export function restoreOriginalFace(
  worn: readonly string[],
  basicFaceCodes: readonly string[],
): string[] {
  if (basicFaceCodes.length === 0) return [...worn];
  const basicBySlot = new Map(basicFaceCodes.map((c) => [itemSlot(c), c]));
  const kept = worn.filter((c) => !basicBySlot.has(itemSlot(c)));
  return [...kept, ...basicBySlot.values()];
}

/**
 * 1:1 tab-scoped `"Restore last saved version"` (`NaClosetLayer::ResetAvatar(false)` 0x2046d2c [S]):
 * - Closet tab restores saved clothes/hair while keeping unsaved Makeup changes.
 * - Makeup tab restores saved Makeup slots while keeping unsaved Closet changes.
 * - Styling tab restores the entire saved outfit.
 */
export function restoreSavedCloset(
  current: readonly string[],
  saved: readonly string[],
  majorTab: ClosetMajorTab,
): string[] {
  if (majorTab === 'styling') return [...saved];
  const keepCurrent =
    majorTab === 'closet'
      ? current.filter((c) => MAKEUP_SLOTS.has(itemSlot(c)))
      : current.filter((c) => !MAKEUP_SLOTS.has(itemSlot(c)));
  const fromSaved =
    majorTab === 'closet'
      ? saved.filter((c) => !MAKEUP_SLOTS.has(itemSlot(c)))
      : saved.filter((c) => MAKEUP_SLOTS.has(itemSlot(c)));
  return [...new Set([...keepCurrent, ...fromSaved])];
}

/**
 * 1:1 Fashion Shop `"Remove all hair and clothes"` baseline (`NaFashionShopLayer::DefaultAvatarSet` 0x170ada0 [S]):
 * strips clothes, hair (and animal fur/ears/tail), leaving only custom face slots (`HE/EB/EY/NO/MO` human, `EY/NO/MO` animal).
 */
export function fashionUndressedCodes(codes: readonly string[], animal: boolean): string[] {
  const keep = animal ? ANIMAL_MAKEUP_SLOTS : MAKEUP_SLOTS;
  return codes.filter((c) => keep.has(itemSlot(c)));
}

/**
 * Fills the native base hair (`CUHA00001`/`CUHA00004`) or animal base fur (`CAFA0005O`) for live preview rendering
 * when the head/hair slot is empty (`AvAvatar::_FillEquipBaseSlot` 0x29b0728, `InitAvatarBaseItem` 0x29a7f84 [S]).
 */
export function withPreviewBase(codes: readonly string[], gender?: string): string[] {
  const norm = (gender ?? 'FEMALE').toUpperCase();
  const key: 'MALE' | 'FEMALE' | 'ANIMAL' = norm === 'ANIMAL' ? 'ANIMAL' : norm === 'MALE' ? 'MALE' : 'FEMALE';
  const needSlot = key === 'ANIMAL' ? 'FA' : 'HA';
  if (codes.some((c) => itemSlot(c) === needSlot)) return [...codes];
  return [...codes, BASE_HEAD_ITEM[key]];
}

/** Strips synthetic unowned native base items injected by Cherry's `AppearanceItemCodes` for rendering. */
export function stripUnownedBaseCodes(
  codes: readonly string[],
  inventory: readonly Pick<ClosetInventoryItem, 'itemCode'>[],
): string[] {
  const owned = new Set(inventory.map((i) => i.itemCode));
  return codes.filter((c) => !NATIVE_BASE_CODES.has(c) || owned.has(c));
}

/** Styling tab sort order (`Closet.plist` `CATEGORY_03`: Newest / Oldest / Favorites). */
export function sortStyleSlots(slots: readonly StyleSlot[], sort: StylingSortMode): StyleSlot[] {
  const copy = [...slots];
  if (sort === 'oldest') return copy.sort((a, b) => a.slotId - b.slotId);
  if (sort === 'favorite') {
    return copy.sort((a, b) => Number(b.bookmarkYn) - Number(a.bookmarkYn) || b.slotId - a.slotId);
  }
  return copy.sort((a, b) => b.slotId - a.slotId);
}

export type StylingCellEntry =
  | { kind: 'saved'; slot: StyleSlot }
  | { kind: 'blank' }
  | { kind: 'unlock' }
  | { kind: 'locked' };

/**
 * 1:1 `NaClosetLayer::numberOfCellsInTableView` (0x1feaaa4) & `NaClosetStylingCell` (`Closet_StylingCell.plist` [S]):
 * saved slots first, then usable empty slots up to `totalSlotCount`, then 1 unlockable slot if `totalSlotCount < maxSlotCount`,
 * then locked slots up to `maxSlotCount`, padded to a multiple of 4 (minimum 4).
 */
export function stylingGridCells(
  sortedSlots: readonly StyleSlot[],
  totalSlotCount: number,
  maxSlotCount: number,
): StylingCellEntry[] {
  const out: StylingCellEntry[] = sortedSlots.map((slot) => ({ kind: 'saved', slot }));
  const total = Math.max(sortedSlots.length, totalSlotCount);
  const max = Math.max(total, maxSlotCount);
  while (out.length < total) out.push({ kind: 'blank' });
  if (total < max) {
    out.push({ kind: 'unlock' });
    while (out.length < max) out.push({ kind: 'locked' });
  }
  const target = Math.max(4, Math.ceil(out.length / 4) * 4);
  while (out.length < target) out.push({ kind: 'locked' });
  return out;
}

/**
 * 1:1 `NaClosetStylingCell::InitAvatar` (0x20414f4 [S]):
 * merges a styling slot's items + dyes with the player's `basicFaceCodes` fallback (for face slots not overridden)
 * and native preview base hair/fur (`withPreviewBase`).
 */
export function buildStylingAvatarItems(
  slot: StyleSlot,
  basicFaceCodes: readonly string[],
  gender?: string,
): AvatarRenderItem[] {
  const dyeByCode = new Map<string, AvatarRenderItem['dyes']>();
  const slotCodes: string[] = [];
  const usedFaceSlots = new Set<string>();
  for (const it of slot.styleSlotItems) {
    slotCodes.push(it.itemCode);
    const s = itemSlot(it.itemCode);
    if (MAKEUP_SLOTS.has(s)) usedFaceSlots.add(s);
    if (it.colorAndTransparencies && it.colorAndTransparencies.length > 0) {
      dyeByCode.set(it.itemCode, it.colorAndTransparencies);
    }
  }
  const fallbackFace = basicFaceCodes.filter((c) => !usedFaceSlots.has(itemSlot(c)));
  const merged = withPreviewBase([...fallbackFace, ...slotCodes], gender);
  return merged.map((code) => ({ code, dyes: dyeByCode.get(code) }));
}

function normalizedOutfitSet(codes: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (const c of codes) {
    if (c && !NATIVE_BASE_CODES.has(c)) set.add(c);
  }
  return set;
}

/** True when two item lists differ as sets (ignoring order and synthetic unowned native base items). */
export function outfitsDiffer(a: readonly string[], b: readonly string[]): boolean {
  const sa = normalizedOutfitSet(a);
  const sb = normalizedOutfitSet(b);
  if (sa.size !== sb.size) return true;
  for (const c of sa) if (!sb.has(c)) return true;
  return false;
}

/**
 * 1:1 Closet unsaved-changes check (`NaClosetLayer::ShowSaveAvatarMessageBox` 0x1fef59c [S]):
 * true whenever the currently equipped outfit/makeup differs from the avatar's last saved outfit.
 */
export function isClosetDirty(equippedCodes: readonly string[], savedCodes: readonly string[]): boolean {
  return outfitsDiffer(equippedCodes, savedCodes);
}

/**
 * 1:1 Fashion Shop unsaved-changes check (`NaFashionShopLayer::keyBackClicked` 0x169cf30 [S]):
 * true whenever try-on items are selected in the cart or the avatar has been undressed for try-on.
 */
export function isFashionShopDirty(cartLength: number, fashionUndressed: boolean): boolean {
  return cartLength > 0 || fashionUndressed;
}
