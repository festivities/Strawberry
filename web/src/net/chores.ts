import type { Notice } from '../world/npcBrain';
import { ApiError } from './gameApi';

/**
 * Room chores: cleaning and watering in any My Room, and the avatar's own cravings. The server names them when a room is
 * entered, the client picks the furniture and says when the avatar is at it [S] `NaQuestManager::HandleQuestCommand`
 * 0x2296824, `AddQuestButton` 0x22747b0, Cherry `internal/lpn/chores.go`.
 */
export type Chore = 'CLEAN' | 'WATER' | 'EAT' | 'SIT' | 'LIE' | 'WASH';

interface ChoreLook {
  /** What the furniture is for, as its file says (field 35). */
  use: number;
  /** Which furniture the server takes it from, by the third and fourth letter [S] `GetQuestTypeViaItemCode` 0x2219f54. */
  kinds: RegExp;
  /** Symbol of `icon_effect` over the furniture [S] `NaAniButton::SetAnimationType` 0x20c4914. */
  icon: string;
  /** Actor state at work; without one the avatar sits, lies or bathes [S] `CInObject::GetInteractionActionType` 0x29f7f80. */
  state?: number;
  /** What the owner of the room hears of it, and does too [S] `_OnMST_INTERIOR_INTERACTION` 0x29e954c. */
  notice?: Notice;
  /** Thought over the avatar, and its idle action meanwhile [S] `AddThinkButton` 0x22198a8, `UpdateRandomIdle` 0x29ae4c0. */
  desire?: { icon: string; state: number };
  /** The card of its daily quest [S] `NaQuestInfoProgress::InitUI` 0x2261e30; strings 1043 and 1041, 1030 and 1031. */
  quest?: { picture: string; text: string; done: string };
}

export const CHORES: Readonly<Record<Chore, ChoreLook>> = {
  CLEAN: {
    use: 1, kinds: /^R.(TA|CL|DR|KI|BA|EL|PR|GO)/, icon: '01_cleaning_r', state: 22, notice: 'clean',
    quest: { picture: 'myroom_popup_deco_quest_item_02.png', text: 'Clean up messy\nrooms.', done: 'Clean\nQUEST COMPLETE' },
  },
  WATER: {
    use: 2, kinds: /^R.PL/, icon: '04_water_r', state: 23, notice: 'water',
    quest: { picture: 'myroom_popup_deco_quest_item_01.png', text: 'Water the thirsty \nplants.', done: 'Water\nQUEST COMPLETE' },
  },
  EAT: { use: 4, kinds: /^R.FD/, icon: '02_eat_r', state: 24, notice: 'eat', desire: { icon: '07_desire_eat', state: 18 } },
  SIT: { use: 5, kinds: /^R.CH/, icon: '05_sit_r', desire: { icon: '07_desire_sit', state: 21 } },
  LIE: { use: 6, kinds: /^R.BE/, icon: '06_sleep_r', desire: { icon: '07_desire_sleep', state: 20 } },
  WASH: { use: 7, kinds: /^R.TB/, icon: '03_wash_r', desire: { icon: '07_desire_wash', state: 19 } },
};

/** The avatar is glad this long after the server's answer; until then it works on [S] `HandleQuestCommand` case 103. */
export const CHORE_GLAD_MS = 1000;
/** Amounts the original has a picture of, over the avatar [S] `NaQuestManager` constructor 0x2264fa8. */
export const GEM_PICTURES: readonly number[] = [5, 10, 60, 110, 300];

/** A command of `tc_questevent_push`, as the bridge passes it on; numbers come as text. */
export interface QuestCommand {
  id: number;
  params: Record<string, string>;
}

const SHOW = 101;
const DONE = 103;
const COMPLETE = 109;

export interface ChoreDone {
  gems: number;
  count: number;
  goal: number;
  /** Gems named by the "QUEST COMPLETE" popup, when this was the day's last one. */
  complete: number;
}

export const choresToShow = (commands: readonly QuestCommand[]): Chore[] =>
  commands.filter((c) => c.id === SHOW && Object.hasOwn(CHORES, c.params.item ?? '')).map((c) => c.params.item as Chore);

/** What a finished chore paid; null when the server refused it. */
export function choreResult(commands: readonly QuestCommand[]): ChoreDone | null {
  const done = commands.find((c) => c.id === DONE)?.params;
  if (!done) return null;
  return {
    gems: Number(done.gem_reward) || 0,
    count: Number(done.quest_count) || 0,
    goal: Number(done.quest_total_count) || 0,
    complete: Number(commands.find((c) => c.id === COMPLETE)?.params.gem_reward) || 0,
  };
}

async function roomEvent(ownerAid: string, item?: string): Promise<QuestCommand[]> {
  const res = await fetch('/api/social/room', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ownerAid, item }),
  });
  if (!res.ok) throw new ApiError(`http ${res.status}`);
  return ((await res.json()) as { commands: QuestCommand[] }).commands;
}

/** Tells the server which room was entered; it names the chores to show there. */
export const enterRoom = async (ownerAid: string): Promise<Chore[]> => choresToShow(await roomEvent(ownerAid));
/** The avatar is at a piece of furniture with a chore. */
export const finishChore = async (ownerAid: string, item: string): Promise<ChoreDone | null> => choreResult(await roomEvent(ownerAid, item));
