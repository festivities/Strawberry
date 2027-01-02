/** Bag, Atelier, Edit Garden and Butler messages of Garden agent 10 (Cherry `internal/lpn/garden_*.go`). */
import {
  pbAllBytes,
  pbBytes,
  pbConcat,
  pbFirstBigInt,
  pbFirstBytes,
  pbFirstNumber,
  pbFirstString,
  pbVarint,
} from './proto';

export type GardenRequest = (msgid: number, body: Uint8Array, replyId: number) => Promise<Uint8Array>;

const NONE = new Uint8Array(0);
const sub = (b: Uint8Array | null, field: number): Uint8Array => (b && pbFirstBytes(b, field)) || NONE;
const ids = (...values: number[]): Uint8Array => pbConcat(...values.map((v, i) => pbVarint(i + 1, v)));

export interface MaterialAsset {
  id: number;
  name: string;
  image: string;
  detail: string;
}

/** `AssetItem`: rows elsewhere in a reply name items by id only. */
function assets(rows: Uint8Array[]): Map<number, MaterialAsset> {
  return new Map(
    rows.map((a) => {
      const id = pbFirstNumber(a, 1);
      return [id, { id, name: pbFirstString(a, 3), image: pbFirstString(a, 6), detail: pbFirstString(a, 7) }];
    }),
  );
}

// ---- Bag ----

export interface BagStack extends MaterialAsset {
  count: number;
}

export function decodeBag(body: Uint8Array): BagStack[] {
  const info = assets(pbAllBytes(body, 3));
  return pbAllBytes(body, 2).flatMap((row) => {
    const asset = info.get(pbFirstNumber(row, 2));
    return asset ? [{ ...asset, count: pbFirstNumber(row, 4) }] : [];
  });
}

export const loadBag = async (ask: GardenRequest): Promise<BagStack[]> => decodeBag(await ask(27, ids(1), 31));
export const loadSmiles = async (ask: GardenRequest): Promise<number> => pbFirstNumber(await ask(26, ids(1), 30), 2);

// ---- Atelier ----

export interface CraftState {
  level: number;
  stamina: number;
  staminaMax: number;
  smiles: number;
}

export interface CraftTheme {
  id: number;
  name: string;
  detail: string;
  banner: string;
  icon: string;
}

export interface CraftDesign {
  id: number;
  clothes: boolean;
  /** Smiles for the blueprint; 0 when it is free or bought. */
  blueprint: number;
  product: string;
  image: string;
  code: string;
  enough: boolean;
  stamina: number;
}

export interface CraftInput {
  name: string;
  image: string;
  have: number;
  need: number;
}

const craftState = (b: Uint8Array): CraftState => ({
  level: pbFirstNumber(b, 1, 1),
  stamina: pbFirstNumber(b, 6),
  staminaMax: pbFirstNumber(b, 7),
  smiles: pbFirstNumber(b, 10),
});

export async function loadAtelier(ask: GardenRequest): Promise<{ state: CraftState; themes: CraftTheme[]; materials: number }> {
  const body = await ask(29, NONE, 34);
  return {
    state: craftState(sub(body, 2)),
    themes: pbAllBytes(body, 3).map((t) => ({
      id: pbFirstNumber(t, 1),
      name: pbFirstString(t, 2),
      detail: pbFirstString(t, 3),
      banner: pbFirstString(t, 12),
      icon: pbFirstString(t, 13),
    })),
    /** The theme behind the MATERIAL button. */
    materials: pbFirstNumber(body, 4),
  };
}

export function decodeCraftTheme(body: Uint8Array): CraftDesign[] {
  const info = assets(pbAllBytes(body, 4));
  const blueprint = (d: Uint8Array) => (pbFirstNumber(sub(d, 4), 1) === 1 ? pbFirstNumber(sub(d, 4), 2) : 0);
  const materials = pbAllBytes(sub(body, 2), 5).map((d) => {
    const asset = info.get(pbFirstNumber(d, 5));
    return {
      id: pbFirstNumber(d, 1),
      clothes: false,
      blueprint: blueprint(d),
      product: asset?.name ?? '',
      image: asset?.image ?? '',
      code: '',
      enough: pbFirstNumber(d, 7) !== 0,
      stamina: pbFirstNumber(d, 8),
    };
  });
  const clothes = pbAllBytes(sub(body, 3), 2).map((d) => {
    const item = sub(sub(d, 5), 1);
    return {
      id: pbFirstNumber(d, 1),
      clothes: true,
      blueprint: blueprint(d),
      product: pbFirstString(item, 4),
      image: '',
      code: pbFirstString(item, 1),
      enough: pbFirstNumber(d, 6) !== 0,
      stamina: pbFirstNumber(d, 7),
    };
  });
  return [...materials, ...clothes];
}

export const loadCraftTheme = async (ask: GardenRequest, id: number): Promise<CraftDesign[]> =>
  decodeCraftTheme(await ask(30, ids(id), 35));

export async function loadCraftInputs(ask: GardenRequest, d: CraftDesign): Promise<CraftInput[]> {
  const body = await ask(31, ids(d.id), 36);
  const info = assets(pbAllBytes(body, 5));
  const rows = d.clothes ? pbAllBytes(sub(body, 4), 3) : pbAllBytes(sub(body, 3), 4);
  return rows.map((r) => {
    const asset = info.get(pbFirstNumber(r, 1));
    return { name: asset?.name ?? '', image: asset?.image ?? '', have: pbFirstNumber(r, 3), need: pbFirstNumber(r, 4) };
  });
}

export const buyBlueprint = async (ask: GardenRequest, d: CraftDesign): Promise<boolean> =>
  pbFirstNumber(await ask(32, ids(d.id), 37), 1) === 0;

/** Makes `count` material items (1..99) or one clothing item; false when the server refused (materials, stamina). */
export async function craft(ask: GardenRequest, d: CraftDesign, count = 1): Promise<boolean> {
  const qty = Math.max(1, Math.min(99, Math.floor(count)));
  const reply = d.clothes
    ? await ask(35, pbConcat(pbVarint(1, d.id), pbVarint(2, 0), pbBytes(3, new TextEncoder().encode(d.code)), pbVarint(4, 0)), 40)
    : await ask(33, ids(d.id, qty), 38);
  return pbFirstNumber(reply, 1) === 0;
}

// ---- Edit Garden ----

export interface GardenPart {
  seq: bigint;
  category: string;
  code: string;
  using: boolean;
}

export const loadGardenParts = async (ask: GardenRequest): Promise<GardenPart[]> =>
  pbAllBytes(await ask(4, NONE, 5), 2).map((i) => ({
    seq: pbFirstBigInt(i, 1),
    category: pbFirstString(i, 2),
    code: pbFirstString(i, 3),
    using: pbFirstNumber(i, 4) !== 0,
  }));

export async function saveGardenParts(ask: GardenRequest, changes: Array<{ before: bigint; after: bigint }>): Promise<boolean> {
  const body = pbConcat(...changes.map((c) => pbBytes(1, pbConcat(pbVarint(1, c.before), pbVarint(2, c.after)))));
  return pbFirstNumber(await ask(5, body, 6), 1) === 0;
}

// ---- Butler ----

export interface Butler {
  id: number;
  name: string;
  image: string;
  chief: boolean;
  /** Seconds left of the contract; 0 without one. */
  remain: number;
  gathering: 'idle' | 'busy' | 'done';
  /** Epoch seconds. */
  gatherEnd: number;
}

export interface ButlerOffer extends Butler {
  freeDays: number;
  periods: Array<{ days: number; cash: number }>;
}

export function decodeButler(detail: Uint8Array): Butler {
  const info = sub(detail, 1);
  const status = pbFirstNumber(detail, 4);
  return {
    id: pbFirstNumber(info, 1),
    name: pbFirstString(info, 2),
    image: pbFirstString(sub(info, 5), 3),
    chief: pbFirstNumber(info, 4) !== 0,
    remain: pbFirstNumber(sub(info, 6), 6),
    gathering: status === 3 ? 'busy' : status === 5 ? 'done' : 'idle',
    gatherEnd: pbFirstNumber(detail, 5),
  };
}

export const loadButlerShop = async (ask: GardenRequest): Promise<ButlerOffer[]> =>
  pbAllBytes(await ask(51, NONE, 60), 2).map((o) => ({
    ...decodeButler(sub(o, 1)),
    freeDays: pbFirstNumber(o, 10) ? pbFirstNumber(o, 11) : 0,
    periods: pbAllBytes(o, 13).map((p) => ({ cash: pbFirstNumber(p, 2), days: pbFirstNumber(p, 3) })),
  }));

/** Every butler; those under contract have time left. The original pads its two-card rows with empty entries. */
export const loadButlerBook = async (ask: GardenRequest): Promise<Butler[]> =>
  pbAllBytes(await ask(53, NONE, 63), 2).map(decodeButler).filter((b) => b.id !== 0);

export const hireButler = async (ask: GardenRequest, id: number, days: number, cash: number, free: boolean): Promise<boolean> =>
  pbFirstNumber(await ask(52, ids(id, 2, cash, free ? 1 : 0, days), 61), 1) === 0;

export const startButler = async (ask: GardenRequest, id: number): Promise<boolean> =>
  pbFirstNumber(await ask(50, ids(id, 2), 59), 1) === 0;

export const setChief = async (ask: GardenRequest, id: number): Promise<boolean> =>
  pbFirstNumber(await ask(56, ids(id), 66), 1) === 0;

/** Claims a finished collection and returns the items, or null when there is none. */
export async function claimButler(ask: GardenRequest, id: number): Promise<string[] | null> {
  const info = sub(await ask(54, ids(id, 1), 64), 2);
  if (info.length === 0) return null;
  const done = await ask(55, ids(id, 1, pbFirstNumber(info, 9)), 65);
  return pbFirstNumber(done, 1) === 0 ? pbAllBytes(sub(info, 4), 1).map((i) => pbFirstString(i, 2)) : null;
}

export interface ButlerSkin {
  id: number;
  name: string;
  image: string;
  owned: boolean;
  worn: boolean;
  cash: number;
}

export function decodeButlerSkins(body: Uint8Array): ButlerSkin[] {
  return pbAllBytes(body, 3).map((r) => {
    const skin = sub(r, 3);
    return {
      id: pbFirstNumber(skin, 1),
      name: pbFirstString(skin, 6),
      image: pbFirstString(skin, 3),
      owned: pbFirstNumber(r, 4) !== 0,
      worn: pbFirstNumber(r, 5) !== 0,
      cash: pbFirstNumber(sub(r, 9), 2),
    };
  });
}

export const loadButlerSkins = async (ask: GardenRequest, butler: number): Promise<ButlerSkin[]> =>
  decodeButlerSkins(await ask(60, ids(butler), 71));
export const buyButlerSkin = async (ask: GardenRequest, butler: number, skin: number): Promise<boolean> =>
  pbFirstNumber(await ask(61, ids(butler, skin), 72), 1) === 0;
export const wearButlerSkin = async (ask: GardenRequest, butler: number, skin: number): Promise<boolean> =>
  pbFirstNumber(await ask(59, ids(butler, skin), 70), 1) === 0;

export interface VoiceBook {
  zip: string;
  lines: Array<{ order: number; label: string; file: string }>;
}

export async function loadVoiceBook(ask: GardenRequest, butler: number): Promise<VoiceBook> {
  const body = await ask(63, ids(butler), 74);
  return {
    zip: pbFirstString(sub(sub(body, 3), 2), 4),
    lines: pbAllBytes(body, 4)
      .map((l) => ({ order: pbFirstNumber(l, 2), label: pbFirstString(l, 4), file: pbFirstString(l, 6).split('/').pop() ?? '' }))
      .sort((a, b) => a.order - b.order),
  };
}

/** The Chat popup of a butler under contract. A result other than 0 is a refusal. */
export interface ButlerTalk {
  result: number;
  text: string;
  /** Labels by place: 1 talk, 2 collecting, 3 butler list, 4 special order, 5 memories; `state` 1 busy, 2 done. */
  buttons: Array<{ place: number; label: string; state: number }>;
}

export async function openButlerChat(ask: GardenRequest, butler: number): Promise<ButlerTalk> {
  const b = await ask(48, ids(butler), 57);
  return {
    result: pbFirstNumber(b, 1),
    text: pbFirstString(b, 2),
    buttons: pbAllBytes(b, 3).map((r) => ({ place: pbFirstNumber(r, 1), label: pbFirstString(r, 2), state: pbFirstNumber(r, 3) })),
  };
}

/** What the butler answers to "Play with me!", or null when refused. */
export async function talkToButler(ask: GardenRequest, butler: number): Promise<string | null> {
  const b = await ask(49, ids(butler), 58);
  return pbFirstNumber(b, 1) === 0 ? pbFirstString(sub(b, 2), 3) : null;
}

export interface ButlerOrder {
  id: number;
  /** Epoch seconds. */
  end: number;
  stars: number;
  count: number;
  reward: ButlerPay;
}

/** 105 Cash, 106 Gems; other kinds name an item. */
export interface ButlerPay {
  type: number;
  amount: number;
  name: string;
}
const pay = (r: Uint8Array): ButlerPay => ({ type: pbFirstNumber(r, 4), amount: pbFirstNumber(r, 3), name: pbFirstString(r, 2) });

/** The butler's open special order, or a new one; a number is the server's refusal. */
export async function loadButlerOrder(ask: GardenRequest, butler: number): Promise<ButlerOrder | number> {
  const b = await ask(64, ids(butler), 75);
  return (
    pbFirstNumber(b, 1) || {
      id: pbFirstNumber(b, 3),
      end: pbFirstNumber(b, 4),
      stars: pbFirstNumber(b, 5) + 1,
      count: pbFirstNumber(b, 6),
      reward: pay(sub(b, 7)),
    }
  );
}

export interface OrderMaterial {
  id: number;
  owned: number;
  image: string;
}
export const loadOrderMaterials = async (ask: GardenRequest, stars: number): Promise<OrderMaterial[]> =>
  pbAllBytes(await ask(66, ids(stars - 1), 77), 1).map((r) => ({
    id: pbFirstNumber(r, 2),
    owned: pbFirstNumber(r, 3),
    image: pbFirstString(r, 6),
  }));

/** Hands the materials over; a number is the server's refusal. */
export async function deliverOrder(
  ask: GardenRequest,
  butler: number,
  order: number,
  picked: ReadonlyMap<number, number>,
): Promise<{ text: string; image: string; reward: ButlerPay } | number> {
  const items = [...picked].map(([id, count]) => pbBytes(3, pbConcat(pbVarint(2, id), pbVarint(3, count))));
  const b = await ask(65, pbConcat(ids(butler, order), ...items), 76);
  const info = sub(b, 2);
  return pbFirstNumber(b, 1) || { text: pbFirstString(info, 5), image: pbFirstString(info, 3), reward: pay(sub(sub(info, 4), 1)) };
}

export interface ButlerMemory {
  id: number;
  title: string;
  image: string;
}
export async function loadMemories(ask: GardenRequest, butler: number): Promise<{ text: string; list: ButlerMemory[] }> {
  const b = await ask(69, ids(butler), 80);
  return {
    text: pbFirstString(b, 2),
    list: pbAllBytes(b, 3).map((r) => ({ id: pbFirstNumber(r, 2), title: pbFirstString(r, 3), image: pbFirstString(r, 6) })),
  };
}

/** The pages of a memory: a picture and what is said over it, or null when refused. */
export async function openMemory(ask: GardenRequest, butler: number, memory: number): Promise<Array<{ image: string; line: string }> | null> {
  const b = await ask(70, ids(butler, memory), 81);
  if (pbFirstNumber(b, 1)) return null;
  return pbAllBytes(b, 4).flatMap((s) => pbAllBytes(s, 5).map((d) => ({ image: pbFirstString(s, 4), line: pbFirstString(d, 3) })));
}
