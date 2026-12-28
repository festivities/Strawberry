/** Boss Raid messages of agent 7 (Cherry `internal/lpn/square_boss*.go`) and the rules of its battle. */
import type { SquareAsk } from './fishing';
import { pbAllBytes, pbBytes, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbFirstString, pbScan, pbVarint } from './proto';

const NONE = new Uint8Array(0);

/** The boss world: entered from the Square, never listed. */
export const BOSS_THEME = 28;
/** Pushes that belong to a raid: icon, touch, member change, start, sticker. */
export const BOSS_PUSH = { icon: 58, touch: 64, member: 70, start: 71, sticker: 79 } as const;

/** The BOSS! GO sign: spends one of the day's tries. The server moves the player with an enter reply right after. */
export async function goToBoss(ask: SquareAsk, refill: boolean): Promise<{ ok: boolean; max: number; left: number; gems: number }> {
  const b = await ask(54, refill ? pbVarint(1, 1) : NONE, 72);
  return {
    ok: pbFirstNumber(b, 1) === 0,
    max: pbFirstNumber(b, 2),
    left: pbFirstNumber(b, 3),
    gems: pbFirstNumber(pbFirstBytes(b, 4) ?? NONE, 2),
  };
}

export interface Boss {
  name: string;
  text: string;
  image: string;
  maxHp: number;
}

const decodeBoss = (b: Uint8Array): Boss => ({
  name: pbFirstString(b, 2),
  image: pbFirstString(b, 3),
  maxHp: pbFirstNumber(b, 4),
  text: pbFirstString(b, 6),
});

export interface Raider {
  aid: string;
  name: string;
  master: boolean;
  ready: boolean;
  rod: string;
  picture: string;
}

const decodeRaider = (u: Uint8Array): Raider => ({
  aid: pbFirstBigInt(u, 1).toString(),
  master: pbFirstNumber(u, 2) !== 0,
  ready: pbFirstNumber(u, 3) === 2,
  rod: pbFirstString(pbFirstBytes(u, 4) ?? NONE, 5),
  picture: pbFirstString(u, 5),
  name: pbFirstString(u, 7) || 'Avatar',
});

export async function loadLobby(ask: SquareAsk): Promise<{ boss: Boss; raiders: Raider[] }> {
  const b = await ask(46, NONE, 59);
  return { boss: decodeBoss(pbFirstBytes(b, 2) ?? NONE), raiders: pbAllBytes(b, 3).map(decodeRaider) };
}

/** `rc_fishing_boss_user_update_push`: one member gone, one new or changed, or both. */
export function updateRaiders(list: readonly Raider[], push: Uint8Array): { raiders: Raider[]; gone: string } {
  const gone = pbFirstBigInt(push, 1).toString();
  const raiders = list.filter((r) => r.aid !== gone);
  const raw = pbFirstBytes(push, 2);
  if (raw) {
    const next = decodeRaider(raw);
    const at = raiders.findIndex((r) => r.aid === next.aid);
    if (at < 0) raiders.push(next);
    else raiders[at] = next;
  }
  return { raiders, gone };
}

export const RAID_STATE = { unready: 0, ready: 1, start: 2 } as const;
export const raidState = (state: number): Uint8Array => pbVarint(1, state);
export const raidSticker = (index: number): Uint8Array => pbConcat(pbVarint(1, 0), pbVarint(2, index));
export const decodeSticker = (b: Uint8Array): { aid: string; index: number } => ({
  aid: pbFirstBigInt(b, 1).toString(),
  index: pbFirstNumber(b, 3),
});
export const kickRaider = async (ask: SquareAsk, aid: string): Promise<boolean> =>
  pbFirstNumber(await ask(48, pbVarint(1, BigInt(aid)), 61), 1) === 0;
export const raidInvite = (aid: string): Uint8Array => pbVarint(1, BigInt(aid));

/** Height of the note board and of one note in the original's points (`FishingBossGame_Main.plist`, `_HitButton.plist`). */
export const BOARD = 300;
export const NOTE = 42;

export interface Note {
  /** Its place in the chart; the server counts hits by it. */
  index: number;
  /** Seconds after the start at which it begins to fall. */
  at: number;
  height: number;
  /** Hits it takes; 0 for an invisible note, which nothing hits. */
  max: number;
}

export interface Battle {
  boss: Boss;
  /** Length in seconds. */
  time: number;
  /** Points per second the notes fall. */
  speed: number;
  notes: Note[];
  aids: string[];
}

/**
 * The chart as a timetable [S] `NaFishingHitButtonMgr::OnUpdate` 0x1e41068, `NaFishingHitButton::StartMove` 0x1dbd6d8:
 * a note crosses the board in the arrival time, and the next one starts when it is wholly on the board. A digit above 1
 * is that many notes high and uses up as many characters.
 */
export function timetable(chart: string, speed: number, hits: ReadonlyMap<number, number>): Note[] {
  const notes: Note[] = [];
  let at = 0;
  for (let index = 0; index < chart.length; ) {
    const digit = Number(chart[index]) || 0;
    const height = NOTE * Math.max(1, digit);
    notes.push({ index, at, height, max: digit ? (hits.get(digit) ?? 5) : 0 });
    at += (height + 1) / speed;
    index += Math.max(1, digit);
  }
  return notes;
}

/** Lower edge of a note above the board's lower edge. */
export const noteY = (n: Note, speed: number, time: number): number => BOARD + 1 - speed * (time - n.at);

/** The falling notes. */
export const notesAt = (b: Battle, time: number): Note[] =>
  b.notes.filter((n) => time >= n.at && noteY(n, b.speed, time) > -n.height);

/**
 * The note a press hits [S] `NaFishingHitButton::IsTouchedButton` 0x1dbdc54: the press and the float must both lie on
 * it. Anything else is a miss.
 */
export const noteUnder = (b: Battle, time: number, press: number, float: number): Note | null =>
  notesAt(b, time).find((n) => {
    const y = noteY(n, b.speed, time);
    return n.max > 0 && press >= y && press <= y + n.height && float >= y && float <= y + n.height;
  }) ?? null;

export function decodeStart(push: Uint8Array): Battle {
  const g = pbFirstBytes(push, 1) ?? NONE;
  const hits = new Map(pbAllBytes(pbFirstBytes(g, 6) ?? NONE, 1).map((n) => [pbFirstNumber(n, 1), pbFirstNumber(n, 2)]));
  const speed = BOARD / Math.max(1, Math.trunc(pbFirstNumber(g, 2) / 1000));
  const aids: string[] = [];
  pbScan(push, (f) => {
    if (f.fieldNum === 2 && f.wireType === 0) aids.push(f.varint.toString());
  });
  return {
    boss: decodeBoss(pbFirstBytes(g, 1) ?? NONE),
    time: Math.trunc(pbFirstNumber(g, 3) / 1000),
    speed,
    notes: timetable(pbFirstString(g, 5), speed, hits),
    aids,
  };
}

/** One press: a hit names its note and counts from 1; a miss names nothing. */
export const raidTouch = (hit: { note: number; count: number } | null): Uint8Array =>
  pbBytes(
    2,
    pbConcat(
      pbVarint(1, hit ? 1 : 0),
      pbVarint(2, Date.now()),
      pbVarint(3, hit?.note ?? 0),
      pbVarint(4, hit?.count ?? 0),
    ),
  );

export const decodeTouch = (b: Uint8Array): { hit: boolean; hp: number; aid: string; damage: number } => {
  const user = pbFirstBytes(b, 3) ?? NONE;
  return {
    hit: pbFirstNumber(b, 1) !== 0,
    hp: pbFirstNumber(pbFirstBytes(b, 2) ?? NONE, 1),
    aid: pbFirstBigInt(user, 1).toString(),
    damage: pbFirstNumber(user, 2),
  };
};

export interface RaidResult {
  caught: boolean;
  ranks: Array<{ aid: string; rank: number; gems: number }>;
  coins: number;
  owned: number;
}

export const decodeResult = (b: Uint8Array): RaidResult => {
  const own = pbFirstBytes(b, 3) ?? NONE;
  return {
    caught: pbFirstNumber(b, 1) !== 0,
    ranks: pbAllBytes(b, 2).map((u) => ({ aid: pbFirstBigInt(u, 1).toString(), rank: pbFirstNumber(u, 2), gems: pbFirstNumber(u, 3) })),
    coins: pbFirstNumber(own, 1) + pbFirstNumber(own, 2),
    owned: pbFirstNumber(own, 3),
  };
};

export interface BossPage {
  page: number;
  pages: number;
  caught: number;
  claimed: boolean;
  name: string;
  text: string;
  image: string;
  reward: string;
}

export async function loadBossPage(ask: SquareAsk, page: number): Promise<BossPage> {
  const b = await ask(56, pbVarint(1, page), 75);
  const info = pbFirstBytes(b, 7) ?? NONE;
  return {
    page: pbFirstNumber(b, 3),
    pages: pbFirstNumber(b, 2),
    claimed: pbFirstNumber(b, 6) !== 0,
    caught: pbFirstNumber(info, 2),
    image: pbFirstString(info, 3),
    name: pbFirstString(info, 4),
    text: pbFirstString(info, 5),
    reward: pbFirstString(b, 9),
  };
}
export const claimBossPage = async (ask: SquareAsk, page: number): Promise<boolean> =>
  pbFirstNumber(await ask(57, pbVarint(1, page), 76), 1) !== 0;
