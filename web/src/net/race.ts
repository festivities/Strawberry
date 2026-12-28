/** Riding Pet Race and Ride Exchange messages of agent 7 (Cherry `internal/lpn/square_racing*.go`). */
import type { SquareAsk } from './fishing';
import { pbAllBytes, pbBytes, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbFirstString, pbScan, pbVarint } from './proto';

const NONE = new Uint8Array(0);
const sub = (b: Uint8Array | null, field: number): Uint8Array => (b && pbFirstBytes(b, field)) || NONE;

/** The racing world: entered from the Square, never listed. */
export const RACE_THEME = 31;
export const RACE_PUSH = { track: 91, countdown: 92, go: 97, finish: 101, result: 102, room: 110 } as const;

/** World px a second for one point of Speed [S] `AvActor::MoveNextActor` 0x29d9a18: 250 × 1.2 × speed / 100. */
export const PX_PER_SPEED = 3;

export interface RidePet {
  id: number;
  code: string;
  name: string;
  power: number;
  speed: number;
  stamina: number;
}

export interface RaceInfo {
  /** The pet of the next race; the server chooses one when nobody did. */
  chosen: number;
  pets: RidePet[];
  level: number;
  grade: number;
  gradeName: string;
  tickets: number;
  maxTickets: number;
}

export function decodeRaceInfo(b: Uint8Array): RaceInfo {
  const user = sub(b, 5);
  const me = sub(user, 1);
  return {
    chosen: pbFirstNumber(b, 2),
    pets: pbAllBytes(b, 3).map((p) => {
      const stat = sub(p, 7);
      return {
        id: pbFirstNumber(p, 1),
        code: pbFirstString(p, 3),
        name: pbFirstString(p, 4),
        power: pbFirstNumber(stat, 1),
        speed: pbFirstNumber(stat, 2),
        stamina: pbFirstNumber(stat, 3),
      };
    }),
    level: pbFirstNumber(me, 5),
    grade: pbFirstNumber(me, 8),
    gradeName: pbFirstString(me, 9),
    tickets: pbFirstNumber(sub(user, 2), 1),
    maxTickets: pbFirstNumber(sub(user, 2), 2),
  };
}
export const loadRaceInfo = async (ask: SquareAsk): Promise<RaceInfo> => decodeRaceInfo(await ask(63, pbVarint(1, 0), 82));
export const chooseRidePet = async (ask: SquareAsk, id: number): Promise<boolean> =>
  pbFirstNumber(await ask(82, pbVarint(1, id), 109), 1) === 0;

const GAME = 1;
/** Makes the waiting room; the bytes name the world to move to (`enterRace`), null is a refusal. */
export async function makeRaceRoom(ask: SquareAsk): Promise<Uint8Array | null> {
  const b = await ask(66, pbConcat(pbVarint(1, 1), pbVarint(2, GAME), pbVarint(3, GAME), pbVarint(7, GAME)), 84);
  return pbFirstNumber(b, 1) === 0 ? sub(b, 4) : null;
}
export async function raceAgain(ask: SquareAsk): Promise<Uint8Array | null> {
  const b = await ask(79, pbVarint(1, 1), 106);
  return pbFirstNumber(b, 1) === 0 ? sub(b, 2) : null;
}
/** Body of `cr_move_Ingame_theme_req` (94); the server answers with an enter reply. */
export const enterRace = (world: Uint8Array): Uint8Array => pbBytes(1, world);
/** `cr_minigame_update_user_state_req` (86): 4 ready, 3 not. */
export const raceReady = (ready: boolean): Uint8Array => pbConcat(pbVarint(1, GAME), pbVarint(2, ready ? 4 : 3));

/** `rc_rpr_user_update_push`: whether the player is ready, and the pet they ride. */
export const decodeRaceRoom = (b: Uint8Array): { ready: boolean; pet: string; petName: string } => ({
  ready: pbFirstNumber(sub(b, 5), 3) !== 0,
  pet: pbFirstString(sub(b, 6), 2),
  petName: pbFirstString(sub(b, 6), 3),
});

export interface RaceTrack {
  /** Tiles; the pet runs straight from one to the other. */
  start: { tx: number; ty: number };
  finish: { tx: number; ty: number };
  pet: string;
  speed: number;
  seconds: number;
  /** One for each position sent, in order. */
  keys: number[];
}

const middle = (area: Uint8Array): { tx: number; ty: number } => ({
  tx: (pbFirstNumber(area, 1) + pbFirstNumber(area, 3)) / 2,
  ty: (pbFirstNumber(area, 2) + pbFirstNumber(area, 4)) / 2,
});

/** `rc_rpr_ready_play`; null when no ticket is left. */
export function decodeTrack(b: Uint8Array): RaceTrack | null {
  if (pbFirstNumber(b, 1)) return null;
  const me = sub(b, 2);
  const pet = sub(me, 5);
  const keys: number[] = [];
  pbScan(b, (f) => {
    if (f.fieldNum === 4 && f.wireType === 0) keys.push(Number(f.varint));
  });
  return {
    start: middle(sub(me, 4)),
    finish: middle(sub(me, 6)),
    pet: pbFirstString(pet, 3),
    speed: pbFirstNumber(sub(pet, 2), 2),
    seconds: pbFirstNumber(b, 7),
    keys,
  };
}

/** `cr_rpr_racing_pos` (76) [S] `_MoveRacingHeroAvatar` 0x18faaf4; the server reads the tile. */
export function racePosition(
  at: { px: number; py: number },
  to: { px: number; py: number },
  dir: number,
  tile: { tx: number; ty: number },
  key: number,
  speed: number,
): Uint8Array {
  const n = (v: number) => Math.max(0, Math.trunc(v));
  return pbConcat(
    pbBytes(1, pbConcat(pbVarint(1, n(at.px)), pbVarint(2, n(at.py)), pbVarint(3, n(to.px)), pbVarint(4, n(to.py)), pbVarint(5, dir), pbVarint(6, 2))),
    pbBytes(2, pbConcat(pbVarint(1, n(tile.tx)), pbVarint(2, n(tile.ty)))),
    pbVarint(3, key),
    pbVarint(4, key ^ speed),
    pbVarint(5, BigInt(Date.now())),
  );
}

export const decodeFinish = (b: Uint8Array): { aid: string; rank: number; seconds: number } => ({
  aid: pbFirstBigInt(b, 1).toString(),
  rank: pbFirstNumber(b, 2),
  seconds: pbFirstNumber(b, 3),
});

export interface RaceOutcome {
  /** 0 for a race the time ran out on. */
  rank: number;
  level: number;
  exp: number;
  expMax: number;
  levelUp: boolean;
  grade: number;
  gradeName: string;
  gradeUp: boolean;
  tickets: number;
  maxTickets: number;
  points: number;
}

export function decodeRaceResult(b: Uint8Array): RaceOutcome {
  const race = sub(b, 1);
  const level = sub(b, 2);
  const ticket = sub(b, 4);
  return {
    rank: pbFirstNumber(race, 2),
    level: pbFirstNumber(race, 3),
    exp: pbFirstNumber(race, 4),
    expMax: pbFirstNumber(race, 5),
    levelUp: pbFirstNumber(race, 6) !== 0,
    grade: pbFirstNumber(race, 8),
    gradeName: pbFirstString(level, 5),
    gradeUp: pbFirstNumber(level, 4) !== 0,
    tickets: pbFirstNumber(ticket, 4),
    maxTickets: pbFirstNumber(ticket, 2),
    points: pbFirstNumber(b, 5),
  };
}

export interface RideOffer {
  id: number;
  code: string;
  name: string;
  price: number;
  owned: boolean;
}

/** The Ride Exchange: items for Ride Points. */
export function decodeRideShop(b: Uint8Array): { shop: number; end: number; points: number; offers: RideOffer[] } {
  const shop = sub(b, 1);
  return {
    shop: pbFirstNumber(shop, 1),
    end: pbFirstNumber(shop, 4),
    points: pbFirstNumber(sub(b, 2), 2),
    offers: pbAllBytes(shop, 7).map((r) => ({
      id: pbFirstNumber(r, 1),
      code: pbFirstString(r, 3),
      name: pbFirstString(r, 13),
      price: pbFirstNumber(r, 7),
      owned: pbFirstNumber(r, 17) === 2,
    })),
  };
}
export const loadRideShop = async (ask: SquareAsk) => decodeRideShop(await ask(61, pbVarint(1, 1), 80));
export const buyRideOffer = async (ask: SquareAsk, shop: number, o: RideOffer): Promise<boolean> =>
  pbFirstNumber(await ask(62, pbConcat(pbVarint(1, shop), pbVarint(2, o.id)), 81), 1) === 0;
