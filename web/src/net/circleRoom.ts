/** Circle room messages of gateway agent 8 (Cherry `internal/lpn/circle.go`). */
import { idToCode } from '../avatar/itemcode';
import type { AgentLink } from './gateway';
import { pbAllBytes, pbConcat, pbFirstBigInt, pbFirstBytes, pbFirstNumber, pbFirstString, pbString, pbVarint } from './proto';
import type { SquarePlayer } from './squareWs';

export const CIRCLE_AGENT = 8;
const ENTER_OK = 196609;
const RELAY_OK = 196865;
const NONE = new Uint8Array(0);

export interface CirclePoints {
  /** Steps the Circle reached, and steps this member claimed. */
  reached: number;
  claimed: number;
  steps: number;
  points: number;
  goal: number;
  from: number;
  canEarn: boolean;
}

export interface CircleMember {
  aid: string;
  name: string;
  /** 2 leader, 1 vice-leader, 0 member. */
  role: number;
  here: boolean;
}

export interface CircleSkin {
  code: string;
  name: string;
  image: string;
  size: string;
  inUse: boolean;
  owned: boolean;
  gems: number;
}

export interface CircleChat {
  aid: string;
  name: string;
  serial: number;
  type: number;
  text: string;
  ms: number;
}

/** A room player in the Square's shape, which the shared scene draws; a Circle room has no pets. */
export function decodeCirclePlayer(b: Uint8Array): SquarePlayer {
  const av = pbFirstBytes(b, 2) ?? NONE;
  const pos = pbFirstBytes(b, 3) ?? NONE;
  const sex = pbFirstNumber(av, 3);
  return {
    aid: pbFirstBigInt(b, 1).toString(),
    name: pbFirstString(av, 2),
    gender: sex === 0 ? 'MALE' : sex === 2 ? 'ANIMAL' : 'FEMALE',
    country: '',
    skin: pbFirstString(av, 9),
    badgeIcon: pbFirstString(av, 10),
    itemCodes: pbAllBytes(av, 14).flatMap((i) => idToCode(pbFirstNumber(i, 1)) ?? []),
    pet: null,
    whisperStep: 0,
    px: pbFirstNumber(pos, 3),
    py: pbFirstNumber(pos, 4),
    dir: pbFirstNumber(pos, 5),
  };
}

export const decodePoints = (b: Uint8Array): CirclePoints => ({
  reached: pbFirstNumber(b, 1),
  claimed: pbFirstNumber(b, 2),
  steps: pbFirstNumber(b, 3),
  points: pbFirstNumber(b, 5),
  goal: pbFirstNumber(b, 6),
  from: pbFirstNumber(b, 7),
  canEarn: pbFirstNumber(b, 9) !== 0,
});

export const decodeChat = (b: Uint8Array): CircleChat => ({
  aid: pbFirstBigInt(b, 1).toString(),
  name: pbFirstString(b, 2),
  serial: pbFirstNumber(b, 3),
  type: pbFirstNumber(b, 4),
  text: pbFirstString(b, 5),
  ms: pbFirstNumber(b, 6),
});

const SIZES = ['', 'S', 'M', 'L'];

export interface CircleRoomState {
  map: string;
  role: number;
  players: SquarePlayer[];
  points: CirclePoints;
}

/** Enters the room of the player's Circle; `resume` returns to the spot a lost connection left. */
export async function enterCircle(link: AgentLink, resume: boolean): Promise<CircleRoomState> {
  const enter = await link.ask(resume ? 2 : 1, NONE, 1);
  if (pbFirstNumber(enter, 1) !== ENTER_OK) throw new Error('You cannot visit this Circle.');
  const relay = await link.ask(4, NONE, 3);
  if (pbFirstNumber(relay, 1) !== RELAY_OK) throw new Error('Invalid request. Please try reconnecting to the Circle room.');
  return {
    map: pbFirstString(enter, 4),
    role: pbFirstNumber(enter, 5),
    players: pbAllBytes(relay, 2).map(decodeCirclePlayer),
    points: decodePoints(pbFirstBytes(relay, 7) ?? NONE),
  };
}

export const circleHistory = async (link: AgentLink): Promise<CircleChat[]> =>
  pbAllBytes(await link.ask(15, pbVarint(1, 0), 14), 2).map(decodeChat);

export const circleMembers = async (link: AgentLink): Promise<CircleMember[]> =>
  pbAllBytes(await link.ask(20, NONE, 29), 2).map((m) => ({
    aid: pbFirstBigInt(m, 1).toString(),
    name: pbFirstString(m, 2),
    role: pbFirstNumber(m, 5),
    here: pbFirstNumber(m, 8) !== 0,
  }));

const ok = async (reply: Promise<Uint8Array>): Promise<boolean> => pbFirstNumber(await reply, 1) === 0;
export const setVice = (link: AgentLink, aid: string, vice: boolean): Promise<boolean> =>
  ok(link.ask(21, pbConcat(pbVarint(1, BigInt(aid)), pbVarint(2, vice ? 1 : 0)), 30));
export const kickMember = (link: AgentLink, aid: string): Promise<boolean> => ok(link.ask(22, pbVarint(1, BigInt(aid)), 31));
export const giveLead = (link: AgentLink, aid: string): Promise<boolean> => ok(link.ask(23, pbVarint(1, BigInt(aid)), 32));

/** Pays the next reached step; the Gems, or null when refused. */
export async function claimPoints(link: AgentLink, step: number): Promise<number | null> {
  const b = await link.ask(33, pbVarint(1, step), 49);
  if (pbFirstNumber(b, 1) !== 0) return null;
  return pbFirstNumber(pbFirstBytes(pbFirstBytes(b, 2) ?? NONE, 2) ?? NONE, 4);
}

export interface CircleMission {
  stage: string;
  goal: number;
  rewards: string[];
  end: number;
  claimable: boolean;
}

/** The member's mission now; null once all are done. */
export async function circleMission(link: AgentLink): Promise<CircleMission | null> {
  const info = pbFirstBytes(await link.ask(34, NONE, 52), 2);
  if (!info) return null;
  const task = pbFirstBytes(info, 3) ?? NONE;
  return {
    stage: pbFirstString(task, 6),
    goal: Number(pbFirstString(task, 4)),
    rewards: pbAllBytes(info, 4).map((r) => pbFirstString(r, 4)),
    end: pbFirstNumber(info, 2),
    claimable: pbFirstNumber(info, 5) !== 0,
  };
}
export const claimMission = (link: AgentLink): Promise<boolean> => ok(link.ask(35, NONE, 53));

export const ownedSkins = async (link: AgentLink): Promise<CircleSkin[]> =>
  pbAllBytes(await link.ask(24, NONE, 36), 2).map((s) => ({
    code: pbFirstString(s, 1),
    name: pbFirstString(s, 5),
    image: pbFirstString(s, 8),
    size: SIZES[pbFirstNumber(s, 6)] ?? '',
    inUse: pbFirstNumber(s, 2) !== 0,
    owned: true,
    gems: 0,
  }));
export const skinsOnSale = async (link: AgentLink): Promise<CircleSkin[]> =>
  pbAllBytes(await link.ask(26, NONE, 38), 2).map((s) => ({
    code: pbFirstString(s, 1),
    name: pbFirstString(s, 4),
    image: pbFirstString(s, 7),
    size: SIZES[pbFirstNumber(s, 5)] ?? '',
    inUse: false,
    owned: pbFirstNumber(s, 16) !== 0,
    gems: pbFirstNumber(s, 12),
  }));
export const useSkin = (link: AgentLink, s: CircleSkin): Promise<boolean> => ok(link.ask(25, pbString(1, s.code), 37));

const purchase = (code: string, gems: number, seller: string): Uint8Array =>
  pbConcat(pbString(1, code), pbString(2, 'GEM'), pbVarint(3, gems), pbString(4, seller));
export const buySkin = (link: AgentLink, s: CircleSkin): Promise<boolean> => ok(link.ask(27, purchase(s.code, s.gems, ''), 39));

export interface CircleUpgrade {
  code: string;
  seller: string;
  now: number;
  next: number;
  gems: number;
  possible: boolean;
}
export async function circleUpgrade(link: AgentLink): Promise<CircleUpgrade | null> {
  const u = pbFirstBytes(await link.ask(28, NONE, 40), 2);
  return (
    u && {
      code: pbFirstString(u, 1),
      seller: pbFirstString(u, 13),
      now: pbFirstNumber(u, 4),
      next: pbFirstNumber(u, 5),
      gems: pbFirstNumber(u, 12),
      possible: pbFirstNumber(u, 14) !== 0,
    }
  );
}
export const buyUpgrade = (link: AgentLink, u: CircleUpgrade): Promise<boolean> =>
  ok(link.ask(29, purchase(u.code, u.gems, u.seller), 41));
