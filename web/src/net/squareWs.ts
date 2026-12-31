import { idToCode } from '../avatar/itemcode';
import { decodeKick, type Kick } from '../world/ball';
import { BOSS_PUSH, BOSS_THEME } from './boss';
import { RACE_PUSH, RACE_THEME } from './race';
import { decodeFisher, decodeSquareNpcs, type SquareNpc } from './fishing';
import {
  pbAllBytes,
  pbBytes,
  pbConcat,
  pbFirstBigInt,
  pbFirstBytes,
  pbFirstNumber,
  pbFirstString,
  pbScan,
  pbVarint,
} from './proto';

/**
 * Live 20-player Square Agent 7 (:10000) gateway client over Strawberry's binary /ws/gateway bridge.
 * Static-confirmed [S] against Cherry internal/lpn/{square,squares,square_whisper,square_highfive,square_pets}.go.
 * Session key & aid injection on cr_login_req (msgid=0) is performed server-side by Strawberry's Go bridge.
 */

export const SQUARE_AGENT = 7;
export const SQUARE_OPEN_BYTE1 = ((SQUARE_AGENT - 1) << 3) | 1; // 0x31
export const SQUARE_DATA_BYTE1 = ((SQUARE_AGENT - 1) << 3) | 0; // 0x30

export const SQUARE_LOGIN_OK = 131073;
export const SQUARE_LOGIN_RESUME = 131074;
export const SQUARE_ENTER_OK = 196609;
export const SQUARE_ENTER_FULL = 196617;
export const SQUARE_ENTER_UNAVAILABLE = 196630;
/** The friend who sent the invitation has left. */
export const SQUARE_ENTER_GONE = 196629;
export const SQUARE_RELAY_OK = 196623;

export const WHISPER_STEP_NONE = 0;
export const WHISPER_STEP_REQUEST = 1;
export const WHISPER_STEP_CANCEL = 2;
export const WHISPER_STEP_RECEIVE = 3;
export const WHISPER_STEP_DECLINE = 4;
export const WHISPER_STEP_MEETING = 5;
export const WHISPER_STEP_CONNECT = 6;
export const WHISPER_STEP_DISCONNECT = 7;

export const WHISPER_ERR_NOT_FOUND = 458754;
export const WHISPER_ERR_BUSY = 458755;
export const WHISPER_ERR_NOT_PAIRED = 458756;

/** `NaWorldManager::eWorldEventType` (`libgame.so` `CreateWorldEvent` 0x18bf1a4 [S]). */
export const SQUARE_EVENT_FIREWORK_NEWYEAR = 4;
export const SQUARE_EVENT_COUNTDOWN = 9;
export const DEFAULT_NEWYEAR_SOUND = 'fx_happynewyear.ogg';

export interface SquareEventNotify {
  eventType: number;
  soundName: string;
}

export interface SquareThemeInfo {
  themeId: number;
  codeSquareEnabled: boolean;
  iconPath: string;
  themeIndex: number;
  name: string;
  listName: string;
  enabled: boolean;
  visible: boolean;
  userCount: number;
}

export interface SquarePetInfo {
  id: number;
  ownerAid: string;
  name: string;
  code: string;
  category: string;
  rideState: number;
}

export interface SquarePlayer {
  aid: string;
  name: string;
  gender: 'FEMALE' | 'MALE' | 'ANIMAL';
  country: string;
  skin: string;
  badgeIcon: string;
  itemCodes: string[];
  pet: SquarePetInfo | null;
  whisperStep: number;
  px: number;
  py: number;
  dir: number;
}

export interface SquareEnterInfo {
  result: number;
  squareCode: number;
  themeId: number;
  mapFile: string;
  npcs: SquareNpc[];
}

export interface SquareChatEvent {
  aid: string;
  serial: number;
  msg: string;
  type: number;
}

export interface SquareWhisperEvent {
  sendAid: string;
  targetAid: string;
  serial: number;
  msg: string;
  step: number;
  result: number;
}

export interface SquareHighFiveEvent {
  ok: boolean;
  myAid: string;
  targetAid: string;
  count: number;
}

export interface SquarePlayerProfile {
  aid: string;
  name: string;
  badgeIcon: string;
}

export interface SquareClientCallbacks {
  onStatus: (status: 'disconnected' | 'connecting' | 'ready' | 'error', detail?: string) => void;
  onThemeList: (themes: SquareThemeInfo[]) => void;
  onEnterResult: (info: SquareEnterInfo) => void;
  onRelayRoster: (players: SquarePlayer[]) => void;
  onPlayerAdd: (player: SquarePlayer) => void;
  onPlayerRemove: (aid: string) => void;
  onPlayerMove: (aid: string, curX: number, curY: number, targetX: number, targetY: number, dir: number) => void;
  onPlayerAction: (aid: string, actionType: number) => void;
  onChat: (chat: SquareChatEvent) => void;
  onWhisper: (ev: SquareWhisperEvent) => void;
  onHighFiveTargets: (targets: string[]) => void;
  /** How many high fives a day the quest asks for, and its Gems. */
  onHighFiveQuest?: (goal: number, gems: number) => void;
  onHighFiveAchieved: (ev: SquareHighFiveEvent) => void;
  onPlayerList: (count: number, cap: number, profiles: SquarePlayerProfile[]) => void;
  onFisher?: (aid: string, fishing: boolean) => void;
  /** Boss Raid and race messages nobody asked for. */
  onBoss?: (msgid: number, body: Uint8Array) => void;
  onRace?: (msgid: number, body: Uint8Array) => void;
  onKick?: (kick: Kick) => void;
  /** The server puts a thing of the scene somewhere: the ball after a goal. */
  onPlaced?: (serial: number, px: number, py: number) => void;
  /** `ok` is false when the server does not let that pet be ridden. */
  onPetRide?: (ok: boolean, aid: string, petId: number, rideState: number) => void;
  /** `rc_notify_npc_update` (44): live NPC / billboard updates (repeated entries processed in order). */
  onNpcUpdate?: (npcs: SquareNpc[]) => void;
  /** `rc_notify_begin_event` (37): Square-wide event start (e.g. countdown 9, New Year fireworks 4). */
  onBeginEvent?: (ev: SquareEventNotify) => void;
  /** `rc_notify_end_event` (38): Square-wide event end. */
  onEndEvent?: (ev: SquareEventNotify) => void;
}

function buildSquareOpenFrame(sid: Uint8Array): Uint8Array {
  const out = new Uint8Array(10);
  out[0] = 0x47; // 'G'
  out[1] = SQUARE_OPEN_BYTE1;
  out.set(sid, 2);
  return out;
}

export function buildSquareDataFrame(sid: Uint8Array, msgid: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  out[0] = 0x47; // 'G'
  out[1] = SQUARE_DATA_BYTE1;
  out.set(sid, 2);
  out[10] = (msgid >> 8) & 0xff;
  out[11] = msgid & 0xff;
  out.set(body, 12);
  return out;
}

export function decodeThemeList(body: Uint8Array): SquareThemeInfo[] {
  const themes: SquareThemeInfo[] = [];
  for (const raw of pbAllBytes(body, 1)) {
    const themeId = pbFirstNumber(raw, 1);
    if (!themeId) continue;
    const name = pbFirstString(raw, 9) || pbFirstString(raw, 17) || 'Square';
    const listName = pbFirstString(raw, 17) || name;
    themes.push({
      themeId,
      codeSquareEnabled: pbFirstNumber(raw, 2) !== 0,
      iconPath: pbFirstString(raw, 7),
      themeIndex: pbFirstNumber(raw, 8),
      name,
      listName,
      enabled: pbFirstNumber(raw, 11) !== 0,
      visible: pbFirstNumber(raw, 14) !== 0,
      userCount: pbFirstNumber(raw, 16),
    });
  }
  themes.sort((a, b) => a.themeIndex - b.themeIndex);
  return themes;
}

export function decodeSquareEnter(body: Uint8Array): SquareEnterInfo {
  return {
    result: pbFirstNumber(body, 1),
    squareCode: pbFirstNumber(body, 3),
    themeId: pbFirstNumber(body, 4),
    mapFile: pbFirstString(body, 6),
    npcs: decodeSquareNpcs(pbFirstBytes(body, 2)),
  };
}

/** Decodes `rc_notify_begin_event` (37) and `rc_notify_end_event` (38): `{1: EventType, 2: SoundName}`. */
export function decodeSquareEventNotify(body: Uint8Array): SquareEventNotify {
  return {
    eventType: pbFirstNumber(body, 1),
    soundName: pbFirstString(body, 2) || DEFAULT_NEWYEAR_SOUND,
  };
}

function decodePetBaseInfo(raw: Uint8Array): SquarePetInfo | null {
  const feat = pbFirstBytes(raw, 1);
  if (!feat) return null;
  const id = pbFirstNumber(feat, 1);
  const code = pbFirstString(feat, 4);
  if (!id || !code) return null;
  return {
    id,
    ownerAid: pbFirstBigInt(feat, 2).toString(),
    name: pbFirstString(feat, 3),
    code,
    category: pbFirstString(feat, 5),
    rideState: pbFirstNumber(raw, 2),
  };
}

export function decodeSquarePlayerInfo(raw: Uint8Array): SquarePlayer | null {
  const aidBig = pbFirstBigInt(raw, 1);
  if (aidBig <= 0n) return null;
  const av = pbFirstBytes(raw, 2);
  const pos = pbFirstBytes(raw, 3);

  let name = 'Avatar';
  let gender: 'FEMALE' | 'MALE' | 'ANIMAL' = 'FEMALE';
  let country = 'US';
  let skin = '';
  let badgeIcon = '';
  let whisperStep = 0;
  let pet: SquarePetInfo | null = null;
  const itemCodes: string[] = [];

  if (av) {
    const parsedName = pbFirstString(av, 3);
    if (parsedName) name = parsedName;
    const sex = pbFirstNumber(av, 4);
    gender = sex === 0 ? 'MALE' : sex === 2 ? 'ANIMAL' : 'FEMALE';
    country = pbFirstString(av, 6) || 'US';
    skin = pbFirstString(av, 10);
    badgeIcon = pbFirstString(av, 12);
    whisperStep = pbFirstNumber(av, 19);
    const petRaw = pbFirstBytes(av, 23);
    if (petRaw) {
      pet = decodePetBaseInfo(petRaw);
    }
    for (const itemMsg of pbAllBytes(av, 24)) {
      const numId = pbFirstNumber(itemMsg, 1);
      if (numId > 0) {
        const code = idToCode(numId);
        if (code) itemCodes.push(code);
      }
    }
  }

  let px = 0;
  let py = 0;
  let dir = 0;
  if (pos) {
    const tx = pbFirstNumber(pos, 3);
    const ty = pbFirstNumber(pos, 4);
    px = tx || pbFirstNumber(pos, 1);
    py = ty || pbFirstNumber(pos, 2);
    dir = pbFirstNumber(pos, 5);
  }

  return {
    aid: aidBig.toString(),
    name,
    gender,
    country,
    skin,
    badgeIcon,
    itemCodes,
    pet,
    whisperStep,
    px,
    py,
    dir,
  };
}

export function decodeSquareRelayRoster(body: Uint8Array): { result: number; players: SquarePlayer[] } {
  const result = pbFirstNumber(body, 1);
  const players: SquarePlayer[] = [];
  for (const pRaw of pbAllBytes(body, 2)) {
    const p = decodeSquarePlayerInfo(pRaw);
    if (p) players.push(p);
  }
  return { result, players };
}

export function decodeSquareChat(body: Uint8Array): SquareChatEvent {
  return {
    aid: pbFirstBigInt(body, 1).toString(),
    serial: pbFirstNumber(body, 2),
    msg: pbFirstString(body, 3),
    type: pbFirstNumber(body, 4),
  };
}

export function decodeSquareWhisper(body: Uint8Array): SquareWhisperEvent {
  return {
    sendAid: pbFirstBigInt(body, 1).toString(),
    targetAid: pbFirstBigInt(body, 2).toString(),
    serial: pbFirstNumber(body, 3),
    msg: pbFirstString(body, 4),
    step: pbFirstNumber(body, 5),
    result: pbFirstNumber(body, 6),
  };
}

export function decodeHighFiveTargets(body: Uint8Array): string[] {
  const out: string[] = [];
  pbScan(body, (f) => {
    if (f.fieldNum === 1 && f.wireType === 0 && f.varint > 0n) {
      out.push(f.varint.toString());
    }
  });
  return out;
}

const QUEST_AGENT = 5;
const HIGH_FIVE_QUEST = 7;

/** `tc_questlist_res` {quest#2 {id#1, master#2 {goal#13, params#21 (JSON)}}}. */
export function decodeHighFiveQuest(body: Uint8Array): { goal: number; gems: number } | null {
  const quest = pbAllBytes(body, 2).find((q) => pbFirstNumber(q, 1) === HIGH_FIVE_QUEST);
  const master = quest && pbFirstBytes(quest, 2);
  const goal = master ? pbFirstNumber(master, 13) : 0;
  if (!master || !goal) return null;
  let gems = 0;
  try {
    gems = Number(JSON.parse(pbFirstString(master, 21)).completed_gem) || 0;
  } catch {
    // none named
  }
  return { goal, gems };
}

export function decodeHighFiveAchieve(body: Uint8Array): SquareHighFiveEvent {
  return {
    ok: pbFirstNumber(body, 1) !== 0,
    myAid: pbFirstBigInt(body, 2).toString(),
    targetAid: pbFirstBigInt(body, 3).toString(),
    count: pbFirstNumber(body, 4),
  };
}

export function encodeSquareMove(
  curX: number,
  curY: number,
  targetX: number,
  targetY: number,
  dir: number,
): Uint8Array {
  const pos = pbConcat(
    pbVarint(1, Math.max(0, Math.round(curX))),
    pbVarint(2, Math.max(0, Math.round(curY))),
    pbVarint(3, Math.max(0, Math.round(targetX))),
    pbVarint(4, Math.max(0, Math.round(targetY))),
    pbVarint(5, Math.max(0, Math.round(dir))),
    pbVarint(6, 1),
  );
  return pbBytes(1, pos);
}

export function encodeSquareWhisper(targetAid: string, step: number, msg = ''): Uint8Array {
  let aidBig = 0n;
  try {
    aidBig = BigInt(targetAid);
  } catch {
    aidBig = 0n;
  }
  const parts: Uint8Array[] = [pbVarint(1, aidBig)];
  if (msg) {
    parts.push(pbBytes(2, new TextEncoder().encode(msg)));
  }
  parts.push(pbVarint(3, step));
  return pbConcat(...parts);
}

export class SquareClient {
  private readonly cb: SquareClientCallbacks;
  private ws: WebSocket | null = null;
  private sid = new Uint8Array(8);
  private loggedIn = false;
  private closedByUser = false;
  private pendingEnter: (() => void) | null = null;
  /** The entry waiting for the login is a return to a Square this page was in. */
  private returning = false;
  private waiting: Array<{ msgid: number; done: (b: Uint8Array) => void; fail: (e: Error) => void }> = [];

  constructor(cb: SquareClientCallbacks) {
    this.cb = cb;
  }

  connect(): void {
    this.closedByUser = false;
    this.loggedIn = false;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.sid = new Uint8Array(8);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(this.sid);
    } else {
      for (let i = 0; i < 8; i++) this.sid[i] = (i * 41 + 19) & 0xff;
    }

    this.cb.onStatus('connecting');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/gateway`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      ws.send(buildSquareOpenFrame(this.sid));
    };

    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      this.handleFrame(new Uint8Array(ev.data));
    };

    ws.onclose = () => {
      if (this.ws !== ws) return; // replaced meanwhile
      this.ws = null;
      this.loggedIn = false;
      this.dropWaiting();
      if (!this.closedByUser) {
        this.cb.onStatus('disconnected');
      }
    };
  }

  disconnect(): void {
    this.closedByUser = true;
    this.loggedIn = false;
    this.pendingEnter = null;
    this.dropWaiting();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.sendData(4, new Uint8Array(0)); // cr_room_exit_req
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  isReady(): boolean {
    return this.loggedIn && this.ws?.readyState === WebSocket.OPEN;
  }

  requestThemeList(): void {
    this.sendData(1, new Uint8Array(0));
  }

  enterSquare(themeId: number, squareCode?: number, returning = false): void {
    if (!this.loggedIn) {
      this.returning = returning;
      this.pendingEnter = () => this.enterSquare(themeId, squareCode);
      if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
        this.connect();
      }
      return;
    }
    const parts: Uint8Array[] = [pbVarint(1, themeId)];
    if (squareCode && squareCode >= 1 && squareCode <= 9999) {
      parts.push(pbVarint(2, squareCode));
    }
    this.sendData(2, pbConcat(...parts));
  }

  /** Follows a friend's invitation into their Square or Boss Raid. */
  acceptInvite(aid: string): void {
    if (this.loggedIn) this.sendData(36, pbVarint(1, BigInt(aid)));
    else this.pendingEnter = () => this.acceptInvite(aid);
  }

  /** Invites a friend to this Square; false when the server left them out. */
  async invite(aid: string): Promise<boolean> {
    const b = await this.ask(35, pbVarint(1, BigInt(aid)), 45);
    let sent = false;
    pbScan(b, (f) => {
      if (f.fieldNum === 2 && f.wireType === 0 && f.varint.toString() === aid) sent = true;
    });
    return sent;
  }

  sendRelayStart(): void {
    this.sendData(5, new Uint8Array(0));
  }

  exitSquare(): void {
    this.sendData(4, new Uint8Array(0));
  }

  sendMove(curX: number, curY: number, targetX: number, targetY: number, dir: number): void {
    this.sendData(6, encodeSquareMove(curX, curY, targetX, targetY, dir));
  }

  sendChat(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.sendData(8, pbBytes(1, new TextEncoder().encode(trimmed)));
  }

  sendAction(actionType: number, dir?: number): void {
    const inner = dir === undefined ? pbVarint(1, actionType) : pbConcat(pbVarint(1, actionType), pbVarint(2, dir));
    this.sendData(9, pbBytes(1, inner));
  }

  sendPetRide(petId: string, on: boolean): void {
    this.sendData(92, pbConcat(pbVarint(1, BigInt(petId)), pbVarint(2, on ? 1 : 0)));
  }

  sendWhisperStep(targetAid: string, step: number): void {
    this.sendData(10, encodeSquareWhisper(targetAid, step));
  }

  sendWhisperChat(targetAid: string, msg: string): void {
    const trimmed = msg.trim();
    if (!trimmed) return;
    this.sendData(10, encodeSquareWhisper(targetAid, WHISPER_STEP_CONNECT, trimmed));
  }

  sendHighFive(targetAid: string): void {
    let aidBig = 0n;
    try {
      aidBig = BigInt(targetAid);
    } catch {
      return;
    }
    if (aidBig <= 0n) return;
    this.sendData(18, pbVarint(1, aidBig));
  }

  requestPlayerList(): void {
    this.sendData(24, new Uint8Array(0));
  }

  /** Sends a request and resolves with the body of the reply numbered `replyId`. */
  ask(msgid: number, body: Uint8Array, replyId: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      if (!this.isReady()) return reject(new Error('closed'));
      const entry = {
        msgid: replyId,
        done: (b: Uint8Array) => (clearTimeout(timer), resolve(b)),
        fail: (e: Error) => (clearTimeout(timer), reject(e)),
      };
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== entry);
        reject(new Error('timed out'));
      }, 8000);
      this.waiting.push(entry);
      this.sendData(msgid, body);
    });
  }

  private dropWaiting(): void {
    const left = this.waiting;
    this.waiting = [];
    left.forEach((w) => w.fail(new Error('closed')));
  }

  sendData(msgid: number, body: Uint8Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(buildSquareDataFrame(this.sid, msgid, body));
  }

  /** Asks the quest agent (5) for its list, which has the high five's goal. */
  private requestQuests(): void {
    const out = new Uint8Array(18);
    out[0] = 0x44; // 'D'
    out.set(this.sid, 2);
    out[10] = QUEST_AGENT;
    this.ws?.send(out);
  }

  private handleFrame(frame: Uint8Array): void {
    if (frame[0] === 0x44 && frame.length > 18 && frame[10] === QUEST_AGENT && frame[16] + frame[17] === 0) {
      const quest = decodeHighFiveQuest(frame.subarray(18));
      if (quest) this.cb.onHighFiveQuest?.(quest.goal, quest.gems);
      return;
    }
    if (frame.length < 10 || frame[0] !== 0x47) return;
    const b1 = frame[1];
    const agent = ((b1 >> 3) & 0x1f) + 1;
    const subtype = b1 & 7;
    if (agent !== SQUARE_AGENT) return;

    // Control open ACK -> send cr_login_req (msgid=0; Go bridge stamps sessionKey + aid)
    if (subtype === 1) {
      this.sendData(0, new Uint8Array(0));
      return;
    }
    if (subtype !== 0 || frame.length < 12) return;

    const msgid = (frame[10] << 8) | frame[11];
    const body = frame.subarray(12);
    const at = this.waiting.findIndex((w) => w.msgid === msgid);
    if (at >= 0) {
      this.waiting.splice(at, 1)[0].done(body);
      return;
    }

    switch (msgid) {
      case 0: {
        // rc_login_res
        const res = pbFirstNumber(body, 1);
        if (res === SQUARE_LOGIN_OK || res === SQUARE_LOGIN_RESUME) {
          this.loggedIn = true;
          this.cb.onStatus('ready');
          this.requestThemeList();
          this.requestQuests();
          const enter = this.pendingEnter;
          this.pendingEnter = null;
          // After a lost connection the server keeps the place for a while (cr_room_enter_resume_req).
          if (this.returning && res === SQUARE_LOGIN_RESUME) this.sendData(3, new Uint8Array(0));
          else enter?.();
          this.returning = false;
        } else {
          this.cb.onStatus('error', `Square login failed (${res})`);
        }
        break;
      }
      case 1: {
        // rc_themelist_res
        this.cb.onThemeList(decodeThemeList(body));
        break;
      }
      case 6: {
        // rc_room_enter_res
        const info = decodeSquareEnter(body);
        this.cb.onEnterResult(info);
        if (info.result === SQUARE_ENTER_OK && info.themeId !== BOSS_THEME && info.themeId !== RACE_THEME) {
          this.sendRelayStart();
        }
        break;
      }
      case 8: {
        // rc_room_relaystart_res
        const { result, players } = decodeSquareRelayRoster(body);
        if (result === SQUARE_RELAY_OK) {
          this.cb.onRelayRoster(players);
          this.requestPlayerList();
        }
        break;
      }
      case 2: {
        // rc_room_adduser_all
        const rawPlayer = pbFirstBytes(body, 1);
        if (rawPlayer) {
          const p = decodeSquarePlayerInfo(rawPlayer);
          if (p) this.cb.onPlayerAdd(p);
        }
        break;
      }
      case 3: {
        // rc_room_deluser_all
        const aid = pbFirstBigInt(body, 1).toString();
        if (aid !== '0') this.cb.onPlayerRemove(aid);
        break;
      }
      case 9: {
        // rc_player_move_all
        const aid = pbFirstBigInt(body, 1).toString();
        const pos = pbFirstBytes(body, 2);
        if (aid !== '0' && pos) {
          const curX = pbFirstNumber(pos, 1);
          const curY = pbFirstNumber(pos, 2);
          const targetX = pbFirstNumber(pos, 3) || curX;
          const targetY = pbFirstNumber(pos, 4) || curY;
          const dir = pbFirstNumber(pos, 5);
          this.cb.onPlayerMove(aid, curX, curY, targetX, targetY, dir);
        }
        break;
      }
      case 10: {
        const f = decodeFisher(body);
        this.cb.onFisher?.(f.aid, f.fishing);
        break;
      }
      case 11: {
        // rc_common_chat_all
        const chat = decodeSquareChat(body);
        if (chat.aid !== '0' && chat.msg) {
          this.cb.onChat(chat);
        }
        break;
      }
      case 12: {
        // rc_player_action_all
        const aid = pbFirstBigInt(body, 1).toString();
        const act = pbFirstBytes(body, 2);
        if (aid !== '0' && act) {
          const actionType = pbFirstNumber(act, 1);
          this.cb.onPlayerAction(aid, actionType);
        }
        break;
      }
      case 13: {
        // rc_trunk_call (whisper)
        this.cb.onWhisper(decodeSquareWhisper(body));
        break;
      }
      case 22: {
        // rc_notify_teleport
        this.cb.onPlaced?.(pbFirstNumber(body, 1), pbFirstNumber(body, 3), pbFirstNumber(body, 4));
        break;
      }
      case 34: {
        // rc_soccer_notify_kickball
        this.cb.onKick?.(decodeKick(body));
        break;
      }
      case 37: {
        // rc_notify_begin_event
        this.cb.onBeginEvent?.(decodeSquareEventNotify(body));
        break;
      }
      case 38: {
        // rc_notify_end_event
        this.cb.onEndEvent?.(decodeSquareEventNotify(body));
        break;
      }
      case 44: {
        // rc_notify_npc_update
        const npcs = decodeSquareNpcs(body);
        if (npcs.length > 0) this.cb.onNpcUpdate?.(npcs);
        break;
      }
      case 24: {
        // rc_current_player_list_res
        const count = pbFirstNumber(body, 1);
        const cap = pbFirstNumber(body, 2) || 20;
        const profiles: SquarePlayerProfile[] = [];
        for (const raw of pbAllBytes(body, 3)) {
          const aid = pbFirstBigInt(raw, 1).toString();
          if (aid === '0') continue;
          profiles.push({
            aid,
            name: pbFirstString(raw, 2) || 'Avatar',
            badgeIcon: pbFirstString(raw, 3),
          });
        }
        this.cb.onPlayerList(count, cap, profiles);
        break;
      }
      case 26: {
        // rc_highfive_target_list_res
        this.cb.onHighFiveTargets(decodeHighFiveTargets(body));
        break;
      }
      case 27: {
        // rc_highfive_achieve_res
        this.cb.onHighFiveAchieved(decodeHighFiveAchieve(body));
        break;
      }
      case 120: {
        // rc_pet_ride_res
        const ok = pbFirstNumber(body, 1) !== 0;
        const aid = pbFirstBigInt(body, 2).toString();
        const petId = pbFirstNumber(body, 3);
        const rideState = pbFirstNumber(body, 4);
        if (aid !== '0') this.cb.onPetRide?.(ok, aid, petId, rideState);
        break;
      }
      default:
        if ((Object.values(BOSS_PUSH) as number[]).includes(msgid)) this.cb.onBoss?.(msgid, body);
        else if ((Object.values(RACE_PUSH) as number[]).includes(msgid)) this.cb.onRace?.(msgid, body);
        break;
    }
  }
}
