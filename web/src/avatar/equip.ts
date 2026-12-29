/** Which worn things a new one takes off. */
import type { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { parseArtsItem } from './artsitem';
import { codeToId, itemAssetBasePath, itemSlot } from './itemcode';

/**
 * Every piece of clothing names its place on the body, 0 to 62: hat, glasses, earrings, bag, wings... Pieces in different places
 * are worn together. The places each one clears besides its own [S] `InitTakeOffItem` 0x29a7684, read from the instructions;
 * the table is not symmetrical there, either (shoes take off 59, which leaves shoes on).
 */
const CLEARS: Readonly<Record<number, readonly number[]>> = {
  0: [50, 53, 55, 56, 58, 60, 61, 62],
  1: [50, 55, 56, 59, 60, 61, 62],
  2: [59, 60, 61, 62],
  7: [53, 54, 55, 56, 61, 62],
  9: [54, 56],
  12: [54, 56, 57],
  14: [57],
  16: [51],
  17: [51],
  18: [58, 61],
  19: [52],
  20: [52],
  22: [23],
  23: [22],
  50: [0, 1, 53, 55, 56, 58, 59, 60, 61, 62],
  51: [16, 17],
  52: [19, 20],
  53: [0, 7, 50, 54, 55, 56, 58, 60, 61, 62],
  54: [7, 9, 12, 53, 55, 56, 57, 61, 62],
  55: [0, 1, 7, 50, 53, 54, 56, 58, 59, 60, 61, 62],
  56: [0, 1, 7, 9, 12, 50, 53, 54, 55, 57, 58, 59, 60, 61, 62],
  57: [12, 14, 54, 56],
  58: [0, 18, 50, 53, 55, 56, 60, 61, 62],
  59: [1, 50, 55, 56, 60, 61, 62],
  60: [0, 1, 2, 50, 53, 55, 56, 58, 59, 61, 62],
  61: [0, 1, 2, 7, 18, 50, 53, 54, 55, 56, 58, 59, 62],
  62: [0, 1, 2, 7, 50, 53, 54, 55, 56, 58, 59, 61],
};

/** Head, brows, eyes, nose, mouth and hair: one of each, and always one. */
const isPart = (code: string): boolean => ['HE', 'FA', 'EB', 'EY', 'NO', 'MO', 'HA'].includes(itemSlot(code));

/** The places of clothes met so far; null for one whose file could not be read. */
export type Places = Map<string, number | null>;

export async function learnPlaces(places: Places, codes: readonly string[], cache: AssetCache, cdn: string): Promise<void> {
  await Promise.all(
    codes
      .filter((c) => !places.has(c) && !isPart(c))
      .map(async (code) => {
        const base = itemAssetBasePath(code);
        const text = base && (await cache.fetchBuffer(resolveAssetUrl(`${base}/1409_iteminfo.artsitem`, cdn)).then((b) => new TextDecoder().decode(b), () => ''));
        places.set(code, text ? (parseArtsItem(codeToId(code)!, text)?.slot ?? null) : null);
      }),
  );
}

function clears(code: string, worn: string, places: Places): boolean {
  if (isPart(code) || isPart(worn)) return itemSlot(code) === itemSlot(worn);
  const [a, b] = [places.get(code) ?? null, places.get(worn) ?? null];
  if (a !== null && b !== null) return a === b || Boolean(CLEARS[a]?.includes(b));
  // Without the files the kinds decide [S] `AvActorPool::CheckEquipItemSlot` 0x29aac48.
  const [s, w] = [itemSlot(code), itemSlot(worn)];
  return s === w || (s === 'ON' && (w === 'TO' || w === 'PA')) || (w === 'ON' && (s === 'TO' || s === 'PA'));
}

/** Puts `code` on, or takes it off when it is worn [S] `AvAvatar::EquipDress` 0x29b0848; parts of the head stay. */
export function equip(code: string, worn: readonly string[], places: Places): string[] {
  if (worn.includes(code)) return isPart(code) ? [...worn] : worn.filter((c) => c !== code);
  return [...worn.filter((c) => !clears(code, c, places)), code];
}
