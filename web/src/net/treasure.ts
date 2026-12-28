/** Treasure World messages of gateway agent 9 (Cherry `internal/lpn/treasure*.go`). */
import type { AgentLink } from './gateway';
import { pbAllBytes, pbBytes, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbFirstString, pbString, pbVarint } from './proto';

export const TREASURE_AGENT = 9;
const NONE = new Uint8Array(0);
/** "+1 Jewel(s)" as a player reads it. */
export const plural = (text: string): string =>
  text.replace(/(\d+)( [^\d\n]*?)\(s\)/g, (_, n: string, name: string) => `${n}${name}${n === '1' ? '' : 's'}`).replace(/\(s\)/g, 's');
const text = (b: Uint8Array, field: number): string => plural(pbFirstString(b, field));
const sub = (b: Uint8Array, field: number): Uint8Array => pbFirstBytes(b, field) ?? NONE;

/** `CellType` of the board's squares. */
export const CELL = { start: 0, coin: 1, exchange: 2, buff: 3, bonus: 4, secret: 5, trap: 6, key: 7, broom: 8, game: 9 } as const;

export interface Tickets {
  count: number;
  max: number;
  /** Seconds to the next free ticket; 0 when full. */
  wait: number;
}

const tickets = (b: Uint8Array, first: number): Tickets => ({
  count: pbFirstNumber(b, first),
  max: pbFirstNumber(b, first + 1),
  wait: pbFirstNumber(b, first + 2),
});

export interface Cell {
  position: number;
  type: number;
}

const cell = (b: Uint8Array): Cell => ({ position: pbFirstNumber(b, 1), type: pbFirstNumber(b, 3) });

/** What a square offers (`CellDetailInfo`): only the part of its own type is filled. */
export interface CellDetail {
  text: string;
  coins: number;
  /** The Jewels held after a bonus. */
  held: number;
  exchange: { left: number; rate: number; limit: number; reset: boolean } | null;
  buff: { code: string; percent: number; state: string } | null;
  secret: { goal: number; count: number; reward: number; ready: boolean } | null;
  trap: { tries: number; done: number; dice: number } | null;
  /** Squares the broom can fly to. */
  broom: number[] | null;
  game: { most: number; multiples: number[] } | null;
}

export function decodeDetail(b: Uint8Array | null): CellDetail | null {
  if (!b) return null;
  const reward = sub(b, 1);
  const part = <T>(field: number, read: (p: Uint8Array) => T): T | null => {
    const p = pbFirstBytes(b, field);
    return p && read(p);
  };
  return {
    text: text(reward, 5),
    coins: pbFirstNumber(sub(reward, 2), 4),
    held: pbFirstNumber(sub(b, 6), 4),
    exchange: part(4, (p) => ({ left: pbFirstNumber(p, 3), rate: pbFirstNumber(p, 4), limit: pbFirstNumber(p, 5), reset: pbFirstNumber(p, 10) !== 0 })),
    buff: part(5, (p) => ({ code: pbFirstString(p, 2), percent: pbFirstNumber(p, 3), state: pbFirstString(p, 6) })),
    secret: part(7, (p) => {
      const q = sub(p, 2);
      return { goal: pbFirstNumber(q, 3), count: pbFirstNumber(q, 4), reward: pbFirstNumber(q, 5), ready: pbFirstNumber(q, 7) !== 0 };
    }),
    trap: part(8, (p) => ({ tries: pbFirstNumber(p, 2), done: pbFirstNumber(p, 3), dice: pbFirstNumber(p, 4) })),
    broom: part(10, (p) => pbAllBytes(p, 2).map((r) => pbFirstNumber(r, 1))),
    game: part(11, (p) => ({ most: pbFirstNumber(p, 7), multiples: varints(p, 4) })),
  };
}

/** Every value of a repeated varint field that is sent unpacked. */
function varints(b: Uint8Array, field: number): number[] {
  const out: number[] = [];
  let at = 0;
  const read = (): number => {
    let v = 0;
    let shift = 1;
    for (;;) {
      const byte = b[at++] ?? 0;
      v += (byte & 0x7f) * shift;
      if (byte < 0x80) return v;
      shift *= 128;
    }
  };
  while (at < b.length) {
    const key = read();
    if ((key & 7) !== 0) return out; // the mini-game part holds varints only
    const v = read();
    if (key >> 3 === field) out.push(v);
  }
  return out;
}

export interface Rank {
  aid: string;
  rank: number;
  points: number;
  name: string;
  grade: string;
}

const myRank = (b: Uint8Array): Rank => ({
  aid: '',
  rank: pbFirstNumber(b, 1),
  points: pbFirstNumber(b, 2),
  name: '',
  grade: pbFirstString(b, 3),
});

export interface Board {
  open: boolean;
  /** Shown instead of the board between seasons. */
  message: string;
  season: string;
  art: { board: string; background: string; banner: string; ticket: string; coin: string; point: string; quest: string };
  names: { ticket: string; coin: string; point: string };
  cells: Cell[];
  newcomer: boolean;
  tickets: Tickets;
  jewels: number;
  buff: number;
  points: number;
  position: number;
  detail: CellDetail | null;
}

export async function openBoard(link: AgentLink): Promise<Board> {
  const enter = await link.ask(1, NONE, 1);
  if (pbFirstNumber(enter, 1) !== 0) throw new Error('');
  const relay = await link.ask(3, NONE, 2);
  if (pbFirstNumber(relay, 1) !== 0) throw new Error('');
  const s = sub(enter, 3);
  const name = (field: number) => text(s, field);
  return {
    open: pbFirstNumber(enter, 2) === 1,
    message: pbFirstString(enter, 7),
    season: pbFirstString(s, 10),
    art: {
      board: pbFirstString(s, 1),
      background: pbFirstString(s, 20),
      banner: pbFirstString(s, 4),
      ticket: pbFirstString(s, 16),
      coin: pbFirstString(s, 18),
      point: pbFirstString(s, 14),
      quest: pbFirstString(s, 22),
    },
    names: { ticket: name(8), coin: name(9), point: name(11) },
    cells: pbAllBytes(enter, 4).map(cell),
    newcomer: pbFirstNumber(enter, 5) === 0,
    tickets: tickets(relay, 2),
    jewels: pbFirstNumber(relay, 6),
    buff: pbFirstNumber(relay, 7),
    points: myRank(sub(relay, 11)).points,
    position: cell(sub(relay, 9)).position,
    detail: decodeDetail(pbFirstBytes(relay, 10)),
  };
}

export interface Landing {
  tickets: Tickets;
  to: Cell;
  detail: CellDetail | null;
  lap: string;
}

/** Rolls the die; null when there is no ticket left. */
export async function roll(link: AgentLink): Promise<(Landing & { dice: number }) | null> {
  const b = await link.ask(4, NONE, 4);
  if (pbFirstNumber(b, 1) !== 0) return null;
  return {
    tickets: tickets(b, 2),
    to: cell(sub(b, 6)),
    detail: decodeDetail(pbFirstBytes(b, 7)),
    dice: pbFirstNumber(b, 8),
    lap: text(sub(b, 9), 5),
  };
}

/** Turns the Mystery Card of a key square: 1 and 2 move the token, 6 and 7 pay Jewels. */
export async function drawCard(link: AgentLink): Promise<(Landing & { card: number; value: number }) | null> {
  const b = await link.ask(10, NONE, 10);
  if (pbFirstNumber(b, 1) !== 0) return null;
  return {
    card: pbFirstNumber(b, 2),
    value: pbFirstNumber(b, 3),
    to: cell(sub(b, 5)),
    detail: decodeDetail(pbFirstBytes(b, 6)),
    lap: text(sub(b, 7), 5),
    tickets: tickets(b, 8),
  };
}

/** Flies to an exchange square; the token's own square stays (and the offer ends) for any other target. */
export async function fly(link: AgentLink, position: number): Promise<Landing> {
  const b = await link.ask(9, pbBytes(1, pbConcat(pbVarint(1, position), pbVarint(2, position))), 9);
  return { to: cell(sub(b, 2)), detail: decodeDetail(pbFirstBytes(b, 3)), tickets: tickets(b, 5), lap: '' };
}

export interface PointsWon {
  text: string;
  points: number;
  multiple: number;
  detail: CellDetail | null;
}

export async function exchange(link: AgentLink, jewels: number): Promise<PointsWon | null> {
  const b = await link.ask(6, pbVarint(1, jewels), 6);
  if (pbFirstNumber(b, 1) !== 0) return null;
  return { text: text(b, 5), points: myRank(sub(b, 3)).points, multiple: 1, detail: decodeDetail(pbFirstBytes(b, 4)) };
}

export async function playCups(link: AgentLink, jewels: number): Promise<PointsWon | null> {
  const b = await link.ask(8, pbVarint(1, jewels), 8);
  if (pbFirstNumber(b, 1) !== 0) return null;
  return { text: text(b, 5), points: myRank(sub(b, 4)).points, multiple: pbFirstNumber(b, 3), detail: decodeDetail(pbFirstBytes(b, 6)) };
}

/** Gems to open a full exchange square again today, or null when it cannot be. */
export async function resetPrice(link: AgentLink): Promise<number | null> {
  const b = await link.ask(27, NONE, 32);
  return pbFirstNumber(b, 1) === 0 ? pbFirstNumber(b, 3) : null;
}
export async function resetExchange(link: AgentLink): Promise<CellDetail | null> {
  const b = await link.ask(7, pbString(1, 'GEM'), 7);
  return pbFirstNumber(b, 1) === 0 ? decodeDetail(pbFirstBytes(b, 5)) : null;
}

export const enableSecret = async (link: AgentLink): Promise<boolean> => pbFirstNumber(await link.ask(26, NONE, 31), 1) === 0;
export async function claimSecret(link: AgentLink): Promise<string | null> {
  const b = await link.ask(25, NONE, 29);
  return pbFirstNumber(b, 1) === 0 ? text(sub(sub(b, 2), 1), 5) : null;
}
export const endTutorial = (link: AgentLink): Promise<Uint8Array> => link.ask(23, NONE, 24);

export interface Task {
  id: number;
  type: number;
  count: number;
  goal: number;
  reward: number;
  /** 0 open, 1 ready to claim, 2 claimed. */
  state: number;
  text: string;
}

export interface Tasks {
  quests: Task[];
  missions: Task[];
  free: boolean;
  /** Unix seconds when a free refresh opens. */
  reset: number;
}

const quest = (b: Uint8Array): Task => ({
  id: pbFirstNumber(b, 1),
  type: pbFirstNumber(b, 2),
  count: pbFirstNumber(b, 3),
  goal: pbFirstNumber(b, 4),
  state: pbFirstNumber(b, 6),
  reward: pbFirstNumber(b, 7),
  text: pbFirstString(b, 8),
});
/** The original's own texts for the mission types (strings 4608-4612). */
const MISSIONS = [
  '',
  'Roll the dice %s times!',
  'Get %s points!',
  'Clear secret quests %s times!',
  'Use Mystery Cards %s times!',
  'Escape traps %s times',
];
const mission = (b: Uint8Array): Task => {
  const goal = pbFirstNumber(b, 4);
  const type = pbFirstNumber(b, 2);
  return {
    id: pbFirstNumber(b, 1),
    type,
    goal,
    count: pbFirstNumber(b, 5),
    reward: pbFirstNumber(b, 6),
    state: pbFirstNumber(b, 8),
    text: (MISSIONS[type] ?? '').replace('%s', String(goal)),
  };
};

export async function loadTasks(link: AgentLink): Promise<Tasks> {
  const b = await link.ask(16, NONE, 17);
  return {
    quests: pbAllBytes(b, 2).map(quest),
    missions: pbAllBytes(b, 3).map(mission),
    free: pbFirstNumber(b, 4) !== 0,
    reset: pbFirstNumber(b, 5),
  };
}
export const refreshQuests = async (link: AgentLink): Promise<boolean> => pbFirstNumber(await link.ask(19, pbVarint(1, 1), 20), 1) === 0;
/** Claims; the reward's text, or null when refused. */
export async function claimTask(link: AgentLink, t: Task, isMission: boolean): Promise<string | null> {
  const b = isMission ? await link.ask(17, pbVarint(1, t.id), 18) : await link.ask(18, pbVarint(1, t.id), 19);
  return pbFirstNumber(b, 1) === 0 ? text(sub(b, isMission ? 2 : 3), 5) : null;
}

export async function loadRanking(link: AgentLink): Promise<{ me: Rank; rows: Rank[] }> {
  const b = await link.ask(11, pbConcat(pbVarint(1, 1), pbVarint(2, 1), pbVarint(3, 100)), 11);
  return {
    me: myRank(sub(b, 2)),
    rows: pbAllBytes(b, 3).map((r) => ({
      aid: pbFirstBigInt(r, 1).toString(),
      rank: pbFirstNumber(r, 2),
      points: pbFirstNumber(r, 3),
      name: pbFirstString(r, 4),
      grade: pbFirstString(r, 7),
    })),
  };
}

export interface PointReward {
  id: number;
  code: string;
  name: string;
  claimed: boolean;
  points: number;
}
export const loadPointRewards = async (link: AgentLink): Promise<PointReward[]> =>
  pbAllBytes(await link.ask(12, NONE, 12), 2).map((r) => ({
    id: pbFirstNumber(r, 1),
    code: pbFirstString(r, 4),
    name: pbFirstString(r, 7),
    claimed: pbFirstNumber(r, 10) !== 0,
    points: pbFirstNumber(r, 11),
  }));
export async function claimPointReward(link: AgentLink, id: number): Promise<string | null> {
  const b = await link.ask(14, pbVarint(1, id), 14);
  return pbFirstNumber(b, 1) === 0 ? pbFirstString(sub(b, 3), 5) : null;
}
/** The season's rank reward: its text, '' when there is none to claim. */
export async function claimRankReward(link: AgentLink): Promise<string> {
  const b = await link.ask(15, NONE, 15);
  const result = pbFirstNumber(b, 1);
  if (result === 65541) return 'The reward distribution period has ended. See you next season!';
  return result === 0 ? pbFirstString(sub(b, 2), 5) : '';
}

export async function ticketCap(link: AgentLink): Promise<{ cap: number; gems: number } | null> {
  const b = await link.ask(20, NONE, 21);
  return pbFirstNumber(b, 1) === 0 ? { cap: pbFirstNumber(b, 2), gems: pbFirstNumber(b, 5) } : null;
}
export async function buyTicketCap(link: AgentLink): Promise<Tickets | null> {
  const b = await link.ask(21, NONE, 22);
  return pbFirstNumber(b, 1) === 0 ? tickets(b, 4) : null;
}
