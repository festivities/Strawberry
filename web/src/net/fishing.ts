/** Square fishing messages of agent 7 (Cherry `internal/lpn/square_fishing.go`). */
import { pbAllBytes, pbAllNumbers, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbFirstString, pbVarint } from './proto';

/** Sends a Square request and resolves with the body of its reply. */
export type SquareAsk = (msgid: number, body: Uint8Array, replyId: number) => Promise<Uint8Array>;

const OK = 393220;
const NONE = new Uint8Array(0);

export const NPC_FISHING_SPOT = 0x3010007;
export const NPC_FISH_SHOP = 0x3010001;
export const NPC_NEWYEAR_COUNTDOWN = 0x3010005;
export const NPC_EXCHANGE = 0x3010034;
/** Riding Pet things of LINE City; their event says what a tap opens. */
export const NPC_RIDE = 0x3010035;
export const RIDE_SHOP = 2;
export const RIDE_RACE = 4;

/** `TLUP::QuestEventType = 1` (`QuestEvent_HappyNewYearCount`, `libgame.so` 0x21ca930 [S]). */
export const TELLUS_EVENT_NEWYEAR_COUNT = 1;
/** `RUGO002LA`: countdown billboard interior on LINE City New Year map (`1912269000.mworldpack`). */
export const NEWYEAR_BILLBOARD_INTERIOR_ID = 122003358;

export interface SquareNpc {
  serial: number;
  kind: number;
  interiorId: number;
  px: number;
  py: number;
  event: number;
  tellusEventId: number;
  tellusEventValues: number[];
}

/**
 * The interior NPCs of `rc_room_enter_res` field 2 (`NpcList`) and `rc_notify_npc_update` (msgid 44):
 * repeated `{1: NPCEnum{2: _SQInteriorNpc}}`.
 */
export function decodeSquareNpcs(list: Uint8Array | null): SquareNpc[] {
  return pbAllBytes(list ?? NONE, 1).flatMap((entry) => {
    const npc = pbFirstBytes(entry, 2);
    if (!npc) return [];
    const interiorApp = pbFirstBytes(npc, 2) ?? NONE;
    const appearance = pbFirstBytes(interiorApp, 1) ?? NONE;
    return [
      {
        serial: pbFirstNumber(npc, 1),
        kind: pbFirstNumber(appearance, 1),
        interiorId: pbFirstNumber(interiorApp, 5),
        px: pbFirstNumber(npc, 10),
        py: pbFirstNumber(npc, 11),
        event: pbFirstNumber(npc, 75) ? pbFirstNumber(npc, 76) : 0,
        tellusEventId: pbFirstNumber(npc, 25),
        tellusEventValues: pbAllNumbers(npc, 26),
      },
    ];
  });
}

export interface Cast {
  /** Milliseconds the float lies still, and then those the player has to press. */
  wait: number;
  hook: number;
  rare: boolean;
}

/** Sits down at a spot; the Gems a second try at a lost rare fish costs, or null when refused. */
export async function beginFishing(ask: SquareAsk, serial: number): Promise<number | null> {
  const b = await ask(27, pbVarint(1, serial), 30);
  return pbFirstNumber(b, 2) === OK ? pbFirstNumber(b, 4) : null;
}

export async function castLine(ask: SquareAsk, retry: boolean): Promise<Cast | null> {
  const b = await ask(29, pbVarint(1, retry ? 1 : 0), 32);
  if (pbFirstNumber(b, 2) !== OK) return null;
  return { wait: pbFirstNumber(b, 3), hook: pbFirstNumber(b, 5), rare: pbFirstNumber(b, 4) !== 0 || pbFirstNumber(b, 6) === 1000 };
}

export interface Catch {
  caught: boolean;
  gems: number;
  name: string;
  level: number;
  image: string;
  rare: boolean;
  baitGone: boolean;
  /** Gems for another try at the same rare fish; 0 without the offer. */
  retry: number;
}

export function decodeCatch(b: Uint8Array): Catch {
  return {
    caught: pbFirstNumber(b, 2) === OK,
    gems: pbFirstNumber(b, 4),
    name: pbFirstString(b, 7),
    level: pbFirstNumber(b, 8),
    image: pbFirstString(b, 16) || pbFirstString(b, 9),
    rare: pbFirstNumber(b, 10) !== 0,
    baitGone: pbFirstNumber(b, 17) !== 0,
    retry: pbFirstNumber(b, 23) ? pbFirstNumber(pbFirstBytes(b, 31) ?? NONE, 2) : 0,
  };
}
export const finishFishing = async (ask: SquareAsk, hooked: boolean): Promise<Catch> =>
  decodeCatch(await ask(30, pbVarint(1, hooked ? 1 : 0), 33));
export const endFishing = (ask: SquareAsk): Promise<Uint8Array> => ask(28, NONE, 31);

export interface FishEntry {
  slot: number;
  /** 0 for a fish not caught yet; the server then names nothing else. */
  count: number;
  name: string;
  level: number;
  image: string;
}

export interface FishPage {
  page: number;
  pages: number;
  fish: FishEntry[];
  gems: number;
  complete: boolean;
  claimed: boolean;
}

export async function loadFishPage(ask: SquareAsk, page: number): Promise<FishPage> {
  const b = await ask(25, pbVarint(1, page), 28);
  return {
    page: pbFirstNumber(b, 3),
    pages: pbFirstNumber(b, 2),
    gems: pbFirstNumber(b, 6),
    complete: pbFirstNumber(b, 9) !== 0,
    claimed: pbFirstNumber(b, 10) !== 0,
    fish: pbAllBytes(pbFirstBytes(b, 8) ?? NONE, 1).map((f) => ({
      slot: pbFirstNumber(f, 1),
      count: pbFirstNumber(f, 3),
      name: pbFirstString(f, 4),
      level: pbFirstNumber(f, 6),
      image: pbFirstString(f, 5),
    })),
  };
}
export const claimFishPage = async (ask: SquareAsk, page: number): Promise<boolean> =>
  pbFirstNumber(await ask(26, pbVarint(1, page), 29), 1) !== 0;

export interface Gear {
  id: number;
  name: string;
  text: string;
  image: string;
  gems: number;
  /** Uses in one purchase. */
  pack: number;
  /** 1 bait, 2 fishing pole. */
  type: number;
  owned: number;
}

export async function loadGear(ask: SquareAsk): Promise<Gear[]> {
  const b = await ask(87, NONE, 115);
  const owned = new Map(pbAllBytes(b, 4).map((i) => [pbFirstNumber(i, 1), pbFirstNumber(i, 3)]));
  const english = (row: Uint8Array, field: number) => pbFirstString(pbFirstBytes(row, field) ?? NONE, 1);
  return pbAllBytes(b, 3).map((r) => ({
    id: pbFirstNumber(r, 3),
    name: english(r, 4),
    text: english(r, 14),
    image: pbFirstString(r, 12),
    gems: pbFirstNumber(r, 6),
    pack: pbFirstNumber(r, 7),
    type: pbFirstNumber(r, 24),
    owned: owned.get(pbFirstNumber(r, 3)) ?? 0,
  }));
}

/** Null when bought, else the original's text for the refusal. */
export async function buyGear(ask: SquareAsk, g: Gear): Promise<string | null> {
  const result = pbFirstNumber(await ask(89, pbConcat(pbVarint(1, g.id), pbVarint(2, 1)), 117), 1);
  if (result === 0) return null;
  // Cherry sends 393236 for a player without the Gems; the original's text for it names no reason.
  return result === 393236 ? 'Not enough gems.' : result === 393237 ? 'Can’t buy more than your retention limit.' : 'This item is currently unavailable.';
}
export const useGear = async (ask: SquareAsk, g: Gear): Promise<boolean> =>
  pbFirstNumber(await ask(90, pbConcat(pbVarint(1, g.id), pbVarint(2, g.type)), 118), 1) === OK;

export interface Trade {
  id: number;
  /** Boss Coins. */
  price: number;
  code: string;
  name: string;
}

export interface Exchange {
  title: string;
  text: string;
  trades: Trade[];
  coins: number;
}

/** The Boss Coin exchange office (Cherry `square_exchange.go`). */
export function decodeExchange(b: Uint8Array): Exchange {
  const group = pbFirstBytes(b, 1) ?? NONE;
  const coins = pbAllBytes(b, 2).find((c) => pbFirstNumber(c, 1) === 3);
  return {
    title: pbFirstString(group, 6),
    text: pbFirstString(group, 7),
    coins: coins ? pbFirstNumber(coins, 2) : 0,
    trades: pbAllBytes(group, 5).map((r) => {
      const item = pbFirstBytes(r, 12) ?? NONE;
      return { id: pbFirstNumber(r, 1), price: pbFirstNumber(r, 7), code: pbFirstString(item, 3), name: pbFirstString(item, 9) };
    }),
  };
}
export const loadExchange = async (ask: SquareAsk): Promise<Exchange> => decodeExchange(await ask(52, pbVarint(1, 1), 68));
export const trade = async (ask: SquareAsk, t: Trade): Promise<boolean> =>
  pbFirstNumber(await ask(53, pbVarint(1, t.id), 69), 1) === 0;

/** `rc_player_status_all`: whether a player is fishing now. */
export const decodeFisher = (b: Uint8Array): { aid: string; fishing: boolean } => ({
  aid: pbFirstBigInt(b, 1).toString(),
  fishing: pbFirstNumber(b, 2) === 20,
});
