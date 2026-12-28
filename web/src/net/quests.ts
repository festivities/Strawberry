/** Quest messages of Garden agent 10 (Cherry `internal/lpn/garden_quest.go`). */
import type { GardenRequest } from './gardenItems';
import { pbAllBytes, pbConcat, pbFirstBytes, pbFirstNumber, pbFirstString, pbVarint } from './proto';

const NONE = new Uint8Array(0);

export interface QuestStep {
  title: string;
  icon: string;
  current: number;
  goal: number;
}

export interface Quest {
  id: number;
  name: string;
  desc: string;
  npc: string;
  /** What must be done before an Episode opens. */
  before: QuestStep | null;
  step: QuestStep;
  rewards: Array<{ coin: 'GEM' | 'CASH'; count: number }>;
  /** 1 open, 3 reward waiting; 2 is claimed for a Task and accepted for a Request or Episode. */
  status: number;
}

export interface QuestBook {
  tasks: Quest[];
  requests: Quest[];
  episodes: Quest[];
  freeCalls: number;
  callGems: number;
  canInvite: boolean;
  done: number;
  max: number;
  /** Epoch milliseconds. */
  reset: number;
}

const step = (b: Uint8Array, title: string, icon: string, current: number, goal: number): QuestStep => ({
  title,
  icon,
  current: pbFirstNumber(b, current),
  goal: pbFirstNumber(b, goal),
});

export function decodeQuest(b: Uint8Array): Quest {
  const before = pbFirstBytes(b, 3);
  const detail = pbFirstBytes(b, 5) ?? NONE;
  const item = pbFirstBytes(detail, 2) ?? NONE;
  return {
    id: pbFirstNumber(b, 1),
    name: pbFirstString(b, 2),
    desc: pbFirstString(b, 12),
    npc: pbFirstString(b, 9),
    before: before && step(before, pbFirstString(before, 1), pbFirstString(before, 4), 2, 3),
    step: step(detail, pbFirstString(item, 6), pbFirstString(item, 2), 3, 4),
    rewards: pbAllBytes(b, 6).map((r) => ({ coin: pbFirstNumber(r, 1) === 3 ? 'CASH' : 'GEM', count: pbFirstNumber(r, 3) })),
    status: pbFirstNumber(b, 7),
  };
}

export function decodeQuestBook(b: Uint8Array): QuestBook {
  return {
    tasks: pbAllBytes(b, 2).map(decodeQuest),
    requests: pbAllBytes(b, 3).map(decodeQuest),
    episodes: pbAllBytes(b, 4).map(decodeQuest),
    freeCalls: pbFirstNumber(b, 5),
    callGems: pbFirstNumber(b, 8),
    canInvite: pbFirstNumber(b, 9) !== 0,
    done: pbFirstNumber(b, 10),
    max: pbFirstNumber(b, 11),
    reset: pbFirstNumber(b, 12),
  };
}

export const loadQuests = async (ask: GardenRequest): Promise<QuestBook> => decodeQuestBook(await ask(15, NONE, 21));

const byId = async (ask: GardenRequest, msgid: number, reply: number, id: number): Promise<boolean> =>
  pbFirstNumber(await ask(msgid, pbVarint(1, id), reply), 2) === 0;
export const acceptQuest = (ask: GardenRequest, id: number): Promise<boolean> => byId(ask, 17, 24, id);
export const claimQuest = (ask: GardenRequest, id: number): Promise<boolean> => byId(ask, 18, 25, id);
export const rejectQuest = (ask: GardenRequest, id: number): Promise<boolean> => byId(ask, 19, 26, id);

/** Neighbours who can be invited; `refresh` pays for another choice. */
export async function pickNeighbors(ask: GardenRequest, refresh: boolean): Promise<{ rows: Quest[]; refreshGems: number; ok: boolean }> {
  const b = await ask(20, pbVarint(1, refresh ? 1 : 0), 27);
  return { rows: pbAllBytes(b, 1).map(decodeQuest), refreshGems: pbFirstNumber(b, 3), ok: pbFirstNumber(b, 5) === 0 };
}

export const callNeighbor = async (ask: GardenRequest, id: number, free: boolean): Promise<boolean> =>
  pbFirstNumber(await ask(22, pbConcat(pbVarint(1, id), pbVarint(2, free ? 1 : 0)), 28), 2) === 0;
