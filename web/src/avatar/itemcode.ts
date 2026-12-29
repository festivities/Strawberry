/**
 * 1:1 clean-room port of LINE PLAY's symbolic item code <-> numeric archive ID mapping.
 * Static-confirmed against libgame.so (`SbItemTable::GetIntIdx`) and Cherry `internal/itemcode/`.
 *
 * Layout: 9 uppercase chars = <attr:RCPG><type:MFUA><cat:2 letters><base36:5 chars>
 * Numeric ID = attr * 1e8 + type * 1e7 + catIdx * 1e5 + base36(code[4:9])
 */

const ATTR_CHARS = '?RCPG';
const TYPE_CHARS = 'MFUA';

// Room categories, catIdx 3..35 in order.
const ROOM_LETTERS = [
  'TA', 'CH', 'CL', 'DR', 'BE', 'KI', 'TB', 'BA', 'EL', 'PR', 'BG', 'WA',
  'TI', 'WD', 'TD', 'DO', 'WI', 'GO', 'PL', 'FD', 'LA', 'AB', 'GC', 'FU',
  'SL', 'PT', 'PI', 'ZA', 'BW', 'BT', 'ZB', 'MP', 'VO',
];

// Clothing categories (attribute C = 2).
const CLOTH_LETTERS: Record<number, string> = {
  38: 'HE',
  39: 'FA',
  40: 'EB',
  41: 'EY',
  42: 'NO',
  43: 'MO',
  44: 'HA',
  50: 'TO',
  51: 'ON',
  52: 'PA',
  53: 'SH',
  54: 'AH',
  55: 'AE',
  56: 'FE',
  57: 'EA',
  58: 'TL',
};

const CLOTH_TO_CAT: Record<string, number> = Object.fromEntries(
  Object.entries(CLOTH_LETTERS).map(([k, v]) => [v, Number(k)]),
);

// Garden categories, catIdx 82..99 in order (libgame qword_3D01050).
const GARDEN_LETTERS = [
  'EF', 'HO', 'LS', 'BH', 'GH', 'MB', 'CI', 'FC', 'SS', 'EV', 'FS', 'BP',
  'ET', 'OR', 'BL', 'ES', 'SO', 'MG',
];

export const CAT_HEAD = 38;
export const CAT_ANIMAL_HEAD = 39;
export const CAT_BROW = 40;
export const CAT_EYE = 41;
export const CAT_NOSE = 42;
export const CAT_MOUTH = 43;
export const CAT_HAIR = 44;
export const CAT_HEAD_LAST = 44;

export type ItemArchiveKind = 'custom' | 'dress' | 'interior' | 'tile' | 'pet' | 'garden';

export function idToCode(id: number): string | null {
  if (!Number.isInteger(id) || id < 100_000_000) {
    return null;
  }
  const attr = Math.floor(id / 100_000_000);
  const typ = Math.floor(id / 10_000_000) % 10;
  const cat = Math.floor(id / 100_000) % 100;
  const base = id % 100_000;
  if (attr < 1 || attr > 4 || typ < 0 || typ > 3) {
    return null;
  }
  let letters = '';
  switch (attr) {
    case 1:
      if (cat >= 3 && cat - 3 < ROOM_LETTERS.length) {
        letters = ROOM_LETTERS[cat - 3];
      }
      break;
    case 2:
      letters = CLOTH_LETTERS[cat] ?? '';
      break;
    case 3:
      if (cat === 64) {
        letters = 'PE';
      }
      break;
    case 4:
      if (cat >= 82 && cat - 82 < GARDEN_LETTERS.length) {
        letters = GARDEN_LETTERS[cat - 82];
      }
      break;
  }
  if (!letters) {
    return null;
  }
  const tail = base.toString(36).toUpperCase().padStart(5, '0');
  if (tail.length !== 5) {
    return null;
  }
  return `${ATTR_CHARS[attr]}${TYPE_CHARS[typ]}${letters}${tail}`;
}

export function codeToId(code: string): number | null {
  if (code.length !== 9) {
    return null;
  }
  const attr = ATTR_CHARS.indexOf(code[0]);
  const typ = TYPE_CHARS.indexOf(code[1]);
  if (attr < 1 || typ < 0) {
    return null;
  }
  const letters = code.slice(2, 4);
  let cat = -1;
  switch (attr) {
    case 1: {
      const idx = ROOM_LETTERS.indexOf(letters);
      if (idx >= 0) cat = idx + 3;
      break;
    }
    case 2:
      if (letters in CLOTH_TO_CAT) cat = CLOTH_TO_CAT[letters];
      break;
    case 3:
      if (letters === 'PE') cat = 64;
      break;
    case 4: {
      const idx = GARDEN_LETTERS.indexOf(letters);
      if (idx >= 0) cat = idx + 82;
      break;
    }
  }
  if (cat < 0) {
    return null;
  }
  const tailStr = code.slice(4);
  if (!/^[0-9A-Z]{5}$/.test(tailStr)) {
    return null;
  }
  const base = parseInt(tailStr, 36);
  if (!Number.isFinite(base) || base < 0 || base >= 100_000) {
    return null;
  }
  const id = attr * 100_000_000 + typ * 10_000_000 + cat * 100_000 + base;
  return idToCode(id) === code ? id : null;
}

export function itemCategoryFromId(id: number): number {
  return Math.floor(id / 100_000) % 100;
}

export function itemArchiveKindFromId(id: number): ItemArchiveKind {
  const attr = Math.floor(id / 100_000_000);
  if (attr === 1) return itemCategoryFromId(id) === 15 ? 'tile' : 'interior'; // floors have a folder of their own [S] `CreateItemFolder` 0x2aefd38
  if (attr === 3) return 'pet';
  if (attr === 4) return 'garden';
  const cat = itemCategoryFromId(id);
  return cat <= CAT_HEAD_LAST ? 'custom' : 'dress';
}

export function itemAssetBasePath(codeOrId: string | number): string | null {
  const id = typeof codeOrId === 'number' ? codeOrId : codeToId(codeOrId);
  if (id === null) {
    return null;
  }
  const kind = itemArchiveKindFromId(id);
  return `/arts_item_${kind}_${id}`;
}

export function itemSlot(code: string): string {
  return code.length === 9 ? code.slice(2, 4) : '';
}

/**
 * What "Remove all hair and clothes" leaves [S] `NaClosetLayer::ClearAllSafeDeleteCurSelectItems` 0x2044dbc (categories 38,
 * 40 to 43), and an animal's head, ears and tail, without which there is nothing to draw.
 */
export const faceOnly = (codes: readonly string[]): string[] =>
  codes.filter((c) => ['HE', 'EB', 'EY', 'NO', 'MO', 'FA', 'EA', 'TL'].includes(itemSlot(c)));

export function isBasicFaceCode(code: string): boolean {
  if (code.length !== 9) return false;
  const p = code.slice(0, 2);
  const slot = code.slice(2, 4);
  if (p === 'CU') {
    return slot === 'HE' || slot === 'EB' || slot === 'EY' || slot === 'NO' || slot === 'MO';
  }
  if (p === 'CA') {
    return slot === 'EY' || slot === 'NO' || slot === 'MO';
  }
  return false;
}

export function isHumanOnly(code: string): boolean {
  if (code.length !== 9 || code.slice(0, 2) !== 'CU') return false;
  const s = code.slice(2, 4);
  return s === 'HA' || s === 'HE' || s === 'EB' || s === 'EY' || s === 'NO' || s === 'MO';
}

export function isAnimalOnly(code: string): boolean {
  if (code.length !== 9 || code.slice(0, 2) !== 'CA') return false;
  const s = code.slice(2, 4);
  return s === 'FA' || s === 'EA' || s === 'TL' || s === 'EY' || s === 'NO' || s === 'MO';
}
