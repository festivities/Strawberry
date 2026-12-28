import { idToCode } from '../avatar/itemcode';
import type { DyeTone } from '../avatar/colors';
import {
  pbAllBytes,
  pbBytes,
  pbConcat,
  pbDecodeString,
  pbFirstBigInt,
  pbFirstBytes,
  pbFirstNumber,
  pbFirstString,
  pbScan,
  pbVarint,
} from './proto';

/**
 * Live Garden Agent 10 (:10000) gateway client over Strawberry's binary /ws/gateway bridge.
 * Static-confirmed [S] against Cherry internal/lpn/{observer,garden,garden_gather,garden_footprint}.go.
 * Session key injection on ch_login_req (msgid=0) happens server-side in Strawberry's Go bridge.
 */

const GARDEN_AGENT = 10;
const GARDEN_OPEN_BYTE1 = ((GARDEN_AGENT - 1) << 3) | 1; // 0x49
const GARDEN_DATA_BYTE1 = ((GARDEN_AGENT - 1) << 3) | 0; // 0x48

export const GARDEN_ENTER_OK = 197377;
export const GARDEN_ENTER_FRIENDS_ONLY = 197416;
export const FOOTPRINT_ALREADY_LEFT = 200707;

export const NPC_HOUSE = 0x3020001;
export const NPC_MAILBOX = 0x3020002;
export const NPC_WARP_STONE = 0x3020003;
export const NPC_FISH_SPOT = 0x3020005;
export const NPC_FOOTPRINTS = 0x302000a;

export interface GardenItemWear {
  itemCode: string;
  dyeType?: number;
  colorAndTransparencies?: DyeTone[];
}

export interface GardenRemotePlayer {
  aid: string;
  name: string;
  gender: 'FEMALE' | 'MALE' | 'ANIMAL';
  skin: string;
  items: GardenItemWear[];
  px: number;
  py: number;
}

export interface GardenNpc {
  serial: number;
  npcIndex: number;
  hostCode: string;
  px: number;
  py: number;
  itemSeq: number;
  dir: number; // 0 fr, 1 br, 2 bl, 3 fl
}

export interface GatherStatusInfo {
  kind: number; // 1=fish, 2=essence, 3=ore
  rest: number;
  max: number;
  cooldownSec: number;
  regenSec: number;
  timeoutSec: number;
  canGather: boolean;
}

export interface FootprintPadState {
  viewIcon: boolean;
  newCount: number;
  resetUnix: number;
}

export interface FootprintRow {
  isNew: boolean;
  aid: string;
  name: string;
  elapsedSec: number;
  messageId: number;
}

export interface GatherRewardEvent {
  kind: number;
  itemId: number;
  name: string;
  imageUrl: string;
  length: number;
  count: number;
}

export interface GardenEnterState {
  ownerAid: string;
  mapStem: string;
  npcs: GardenNpc[];
}

export interface GardenRelayState {
  players: GardenRemotePlayer[];
  npcs: GardenNpc[];
  gatherInfos: GatherStatusInfo[];
  footprint: FootprintPadState;
  /** The owner's chief butler; only the first reply after entering carries it. */
  butler: GardenRemotePlayer | null;
}

export interface GardenWsCallbacks {
  onStatus: (status: 'disconnected' | 'connecting' | 'ready' | 'error', detail?: string) => void;
  onEnter: (info: GardenEnterState) => void;
  onEnterRefused: (reason: string) => void;
  onRelay: (relay: GardenRelayState) => void;
  onPlayerLeave: (aid: string) => void;
  onPlayerMove: (aid: string, curX: number, curY: number, targetX: number, targetY: number) => void;
  onPlayerAction: (aid: string, actionType: number) => void;
  onGatherReward: (reward: GatherRewardEvent) => void;
  onFootprintUpdate: (pad: FootprintPadState) => void;
  onBalanceRefresh: () => void;
}

function buildOpenFrame(sid: Uint8Array): Uint8Array {
  const f = new Uint8Array(10);
  f[0] = 0x47; // 'G'
  f[1] = GARDEN_OPEN_BYTE1;
  f.set(sid, 2);
  return f;
}

function buildDataFrame(sid: Uint8Array, msgid: number, body: Uint8Array = new Uint8Array(0)): Uint8Array {
  const f = new Uint8Array(12 + body.length);
  f[0] = 0x47; // 'G'
  f[1] = GARDEN_DATA_BYTE1;
  f.set(sid, 2);
  f[10] = (msgid >> 8) & 0xff;
  f[11] = msgid & 0xff;
  f.set(body, 12);
  return f;
}

export function decodeNpcList(listBytes: Uint8Array | null): GardenNpc[] {
  if (!listBytes) return [];
  const out: GardenNpc[] = [];
  for (const entry of pbAllBytes(listBytes, 1)) {
    const npcBytes = pbFirstBytes(entry, 3);
    if (!npcBytes) continue;
    const serial = pbFirstNumber(npcBytes, 1, 0);
    const interior = pbFirstBytes(npcBytes, 2);
    const appearance = interior ? pbFirstBytes(interior, 1) : null;
    const npcIndex = appearance ? pbFirstNumber(appearance, 1, 0) : 0;
    const dir = (appearance ? pbFirstNumber(appearance, 5, 3) : 3) & 3;
    const hostCode = interior ? pbFirstString(interior, 5, '') : '';
    const pos = pbFirstBytes(npcBytes, 3);
    const px = pos ? pbFirstNumber(pos, 1, 0) : 0;
    const py = pos ? pbFirstNumber(pos, 2, 0) : 0;
    const itemSeq = pbFirstNumber(npcBytes, 8, 0);
    if (serial > 0) {
      out.push({ serial, npcIndex, hostCode, px, py, itemSeq, dir });
    }
  }
  return out;
}

function decodeGender(sexNum: number): 'FEMALE' | 'MALE' | 'ANIMAL' {
  if (sexNum === 1) return 'MALE';
  if (sexNum === 3) return 'ANIMAL';
  return 'FEMALE';
}

/** Actor id of the chief butler, which has no avatar id. */
export const BUTLER_AID = 'butler';

/** `ButlerInfo`: the chief butler wears its skin's items and stands at its position (px, py). */
export function decodeChiefButler(info: Uint8Array | null): GardenRemotePlayer | null {
  const skin = info && pbFirstBytes(info, 5);
  const at = info && pbFirstBytes(info, 7);
  if (!info || !skin || !at) return null;
  return {
    aid: BUTLER_AID,
    name: pbFirstString(info, 2),
    gender: decodeGender(pbFirstNumber(info, 3, 2)),
    skin: String(pbFirstNumber(skin, 4)),
    items: pbAllBytes(skin, 5).flatMap((i) => {
      const itemCode = idToCode(pbFirstNumber(i, 1));
      return itemCode ? [{ itemCode }] : [];
    }),
    px: pbFirstNumber(at, 1),
    py: pbFirstNumber(at, 2),
  };
}

export function decodeRemotePlayers(body: Uint8Array): GardenRemotePlayer[] {
  const out: GardenRemotePlayer[] = [];
  for (const pBytes of pbAllBytes(body, 2)) {
    const key = pbFirstBytes(pBytes, 1);
    const av = pbFirstBytes(pBytes, 2);
    const move = pbFirstBytes(pBytes, 3);
    const aid = key ? pbFirstBigInt(key, 2, 0n).toString() : '0';
    if (aid === '0') continue;

    const name = av ? pbFirstString(av, 1, 'Avatar') : 'Avatar';
    const gender = decodeGender(av ? pbFirstNumber(av, 2, 2) : 2);
    const skin = av ? pbFirstString(av, 7) : '';
    const items: GardenItemWear[] = [];
    if (av) {
      for (const itBytes of pbAllBytes(av, 13)) {
        const numId = pbFirstNumber(itBytes, 1, 0);
        const code = numId > 0 ? idToCode(numId) : null;
        if (!code) continue;
        const dyeType = pbFirstNumber(itBytes, 3, 0);
        const tones: DyeTone[] = [];
        for (const layer of pbAllBytes(itBytes, 4)) {
          const cc = pbFirstString(layer, 1, '');
          const tr = pbFirstNumber(layer, 2, 0);
          if (cc) tones.push({ colorCode: cc, transparency: tr });
        }
        items.push({
          itemCode: code,
          dyeType: dyeType || undefined,
          colorAndTransparencies: tones.length > 0 ? tones : undefined,
        });
      }
    }
    const curPos = move ? pbFirstBytes(move, 1) : null;
    const px = curPos ? pbFirstNumber(curPos, 1, 2040) : 2040;
    const py = curPos ? pbFirstNumber(curPos, 2, 1000) : 1000;
    out.push({ aid, name, gender, skin, items, px, py });
  }
  return out;
}

export function decodeGatherInfo(buf: Uint8Array): GatherStatusInfo {
  return {
    kind: pbFirstNumber(buf, 1, 0),
    rest: pbFirstNumber(buf, 2, 0),
    max: pbFirstNumber(buf, 3, 0),
    cooldownSec: pbFirstNumber(buf, 4, 0),
    regenSec: pbFirstNumber(buf, 5, 0),
    timeoutSec: pbFirstNumber(buf, 6, 30),
    canGather: pbFirstNumber(buf, 7, 0) !== 0,
  };
}

export function decodeFootprintIcon(buf: Uint8Array | null): FootprintPadState {
  if (!buf) return { viewIcon: false, newCount: 0, resetUnix: 0 };
  return {
    viewIcon: pbFirstNumber(buf, 1, 0) !== 0,
    newCount: pbFirstNumber(buf, 2, 0),
    resetUnix: pbFirstNumber(buf, 4, 0),
  };
}

export function decodeFootprintList(body: Uint8Array): FootprintRow[] {
  const rows: FootprintRow[] = [];
  for (const rowBytes of pbAllBytes(body, 3)) {
    const isNew = pbFirstNumber(rowBytes, 1, 0) !== 0;
    const prof = pbFirstBytes(rowBytes, 2);
    const aid = prof ? pbFirstBigInt(prof, 1, 0n).toString() : '0';
    const name = prof ? pbFirstString(prof, 2, 'Avatar') : 'Avatar';
    const elapsedSec = pbFirstNumber(rowBytes, 3, 0);
    const messageId = pbFirstNumber(rowBytes, 4, 1);
    if (aid !== '0') {
      rows.push({ isNew, aid, name, elapsedSec, messageId });
    }
  }
  return rows;
}

export async function fetchRandomGardenHost(): Promise<string | null> {
  const res = await fetch('/v4/room/random/hostaid', { credentials: 'include' });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: { hostAid?: string | number; aid?: string | number } | string | number };
  if (typeof data.result === 'string' || typeof data.result === 'number') {
    return String(data.result);
  }
  const id = data.result?.hostAid ?? data.result?.aid;
  return id ? String(id) : null;
}

type PendingWaiter = {
  resolve: (body: Uint8Array) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class GardenGatewayClient {
  private ws: WebSocket | null = null;
  private sid = new Uint8Array([0x00, 0x01, 0x00, 0x01, 0x00, 0x71, 0x00, 0x01]);
  private loggedIn = false;
  private inGarden = false;
  private desiredOwnerAid = '';
  private readonly cb: GardenWsCallbacks;
  private readonly waiters = new Map<number, PendingWaiter[]>();

  constructor(cb: GardenWsCallbacks) {
    this.cb = cb;
  }

  connectAndEnter(ownerAid: string): void {
    this.desiredOwnerAid = ownerAid;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.loggedIn) {
      this.cb.onStatus('connecting'); // the server drops other requests until the relay starts again
      this.sendEnter(ownerAid);
      return;
    }
    this.disconnect();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/gateway`;
    this.cb.onStatus('connecting', 'Connecting to Garden…');

    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      // Open Agent 10 Garden tunnel
      ws.send(buildOpenFrame(this.sid));
    });

    ws.addEventListener('message', (evt) => {
      if (!(evt.data instanceof ArrayBuffer)) return;
      this.handleFrame(new Uint8Array(evt.data));
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) {
        this.ws = null;
        this.loggedIn = false;
        this.inGarden = false;
        this.rejectWaiters(new Error('Garden connection closed'));
        this.cb.onStatus('disconnected');
      }
    });

    ws.addEventListener('error', () => {
      if (this.ws === ws) {
        this.cb.onStatus('error', 'Garden gateway error');
      }
    });
  }

  disconnect(): void {
    this.loggedIn = false;
    this.inGarden = false;
    this.rejectWaiters(new Error('Garden disconnected'));
    if (this.ws) {
      try {
        this.ws.close(1000, 'leave garden');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  private sendFrame(frame: Uint8Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(frame);
  }

  private sendEnter(ownerAid: string): void {
    let ownerBig = 0n;
    try {
      ownerBig = BigInt(ownerAid);
    } catch {
      return;
    }
    if (ownerBig <= 0n) return;
    this.sendFrame(buildDataFrame(this.sid, 1, pbVarint(1, ownerBig)));
  }

  /** Sends one Garden request (Bag, Atelier, Edit Garden, Butler) and resolves with the body of its reply message. */
  async request(msgid: number, body: Uint8Array, replyId: number): Promise<Uint8Array> {
    const reply = this.waitForMsg(replyId);
    this.sendFrame(buildDataFrame(this.sid, msgid, body));
    return reply;
  }

  private waitForMsg(msgid: number, timeoutMs = 8000): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const list = this.waiters.get(msgid);
        if (list) {
          const idx = list.findIndex((w) => w.timer === timer);
          if (idx >= 0) list.splice(idx, 1);
        }
        reject(new Error(`Garden msg ${msgid} timed out`));
      }, timeoutMs);
      const list = this.waiters.get(msgid) ?? [];
      list.push({ resolve, reject, timer });
      this.waiters.set(msgid, list);
    });
  }

  private resolveWaiter(msgid: number, body: Uint8Array): void {
    const list = this.waiters.get(msgid);
    if (!list || list.length === 0) return;
    const next = list.shift()!;
    clearTimeout(next.timer);
    next.resolve(body);
  }

  private rejectWaiters(err: Error): void {
    for (const [, list] of this.waiters) {
      for (const w of list) {
        clearTimeout(w.timer);
        w.reject(err);
      }
    }
    this.waiters.clear();
  }

  private handleFrame(frame: Uint8Array): void {
    if (frame.length < 10 || frame[0] !== 0x47) return; // 'G'
    const agent = (frame[1] >> 3) + 1;
    const subtype = frame[1] & 7;
    if (agent !== GARDEN_AGENT) return;

    // Open-control ack (18 bytes, subtype 1) → send ch_login_req (msgid=0; bridge injects sessionKey+aid)
    if (subtype === 1) {
      this.sendFrame(buildDataFrame(this.sid, 0, new Uint8Array(0)));
      return;
    }

    if (subtype !== 0 || frame.length < 12) return;
    const msgid = (frame[10] << 8) | frame[11];
    const body = frame.subarray(12);

    this.resolveWaiter(msgid, body);

    switch (msgid) {
      case 0: {
        // hc_login_res
        this.loggedIn = true;
        if (this.desiredOwnerAid) {
          this.sendEnter(this.desiredOwnerAid);
        }
        break;
      }
      case 1: {
        // hc_room_enter_res
        const res = pbFirstNumber(body, 1, 0);
        if (res !== GARDEN_ENTER_OK && this.inGarden) this.cb.onStatus('ready'); // the player stays where they were
        if (res === GARDEN_ENTER_FRIENDS_ONLY) {
          this.cb.onEnterRefused('Only friends can visit this Garden.');
          return;
        }
        if (res !== GARDEN_ENTER_OK) {
          this.cb.onEnterRefused('Unable to visit a Garden due to too many PLAY-ers visiting. Please wait a moment and try again.');
          return;
        }
        const mapStem = pbFirstString(body, 4, '');
        const ownerAid = pbFirstBigInt(body, 5, 0n).toString();
        const npcs = decodeNpcList(pbFirstBytes(body, 2));
        this.cb.onEnter({ ownerAid, mapStem, npcs });
        // Immediately start live relay (ch 3, empty body)
        this.sendFrame(buildDataFrame(this.sid, 3, new Uint8Array(0)));
        break;
      }
      case 3: {
        // hc_room_relaystart_res (initial + live join push)
        const players = decodeRemotePlayers(body);
        const npcs = decodeNpcList(pbFirstBytes(body, 3));
        const gatherInfos = pbAllBytes(body, 4).map(decodeGatherInfo);
        const footprint = decodeFootprintIcon(pbFirstBytes(body, 5));
        this.inGarden = true;
        this.cb.onStatus('ready');
        const butler = decodeChiefButler(pbFirstBytes(body, 8));
        this.cb.onRelay({ players, npcs, gatherInfos, footprint, butler });
        break;
      }
      case 9: {
        // hc_delete_actor_push
        const key = pbFirstBytes(body, 1);
        const aid = key ? pbFirstBigInt(key, 2, 0n).toString() : '0';
        if (aid !== '0') this.cb.onPlayerLeave(aid);
        break;
      }
      case 12: {
        // hc_actor_move_push
        const key = pbFirstBytes(body, 1);
        const mi = pbFirstBytes(body, 2);
        const aid = key ? pbFirstBigInt(key, 2, 0n).toString() : '0';
        const cur = mi ? pbFirstBytes(mi, 1) : null;
        const tgt = mi ? pbFirstBytes(mi, 2) : null;
        if (aid !== '0' && tgt) {
          const curX = cur ? pbFirstNumber(cur, 1, 0) : 0;
          const curY = cur ? pbFirstNumber(cur, 2, 0) : 0;
          const tgtX = pbFirstNumber(tgt, 1, curX);
          const tgtY = pbFirstNumber(tgt, 2, curY);
          this.cb.onPlayerMove(aid, curX, curY, tgtX, tgtY);
        }
        break;
      }
      case 13: {
        // hc_actor_action_push
        const key = pbFirstBytes(body, 1);
        const ai = pbFirstBytes(body, 2);
        const aid = key ? pbFirstBigInt(key, 2, 0n).toString() : '0';
        const act = ai ? pbFirstNumber(ai, 1, 0) : 0;
        if (aid !== '0' && act > 0) this.cb.onPlayerAction(aid, act);
        break;
      }
      case 28: {
        // hc_money_sync_push
        this.cb.onBalanceRefresh();
        break;
      }
      case 41: {
        // hc_gather_reward_push
        const kind = pbFirstNumber(body, 1, 0);
        const rBytes = pbFirstBytes(body, 2);
        if (rBytes) {
          let name = '';
          let imageUrl = '';
          pbScan(rBytes, (f) => {
            if (f.fieldNum === 4 && f.wireType === 2) imageUrl = pbDecodeString(f.bytes);
            if (f.fieldNum === 7 && f.wireType === 2) name = pbDecodeString(f.bytes);
          });
          this.cb.onGatherReward({
            kind,
            itemId: pbFirstNumber(rBytes, 1, 0),
            length: pbFirstNumber(rBytes, 3, 0),
            imageUrl,
            name: name || 'Garden Material',
            count: pbFirstNumber(rBytes, 10, 1),
          });
        }
        break;
      }
      case 43: {
        // hc_footprint_icon_update_push
        this.cb.onFootprintUpdate(decodeFootprintIcon(pbFirstBytes(body, 1)));
        break;
      }
    }
  }

  async beginGather(
    serial: number,
    actionType: number,
  ): Promise<{ ok: boolean; grade: number; itemId: number; gatherInfo?: GatherStatusInfo }> {
    const key = pbConcat(pbVarint(1, 3), pbVarint(2, serial));
    const action = pbVarint(1, actionType);
    const info = pbBytes(3, action);
    const body = pbConcat(pbBytes(1, key), pbBytes(2, info));
    const p = this.waitForMsg(17);
    this.sendFrame(buildDataFrame(this.sid, 12, body));
    const reply = await p;
    const result = pbFirstNumber(reply, 1, 1);
    const itemBytes = pbFirstBytes(reply, 3);
    const infoBytes = pbFirstBytes(reply, 4);
    return {
      ok: result === 0,
      itemId: itemBytes ? pbFirstNumber(itemBytes, 1, 0) : 0,
      grade: itemBytes ? pbFirstNumber(itemBytes, 2, 1) : 1,
      gatherInfo: infoBytes ? decodeGatherInfo(infoBytes) : undefined,
    };
  }

  async doGatherTouch(serial: number): Promise<boolean> {
    const key = pbConcat(pbVarint(1, 3), pbVarint(2, serial));
    const body = pbBytes(1, key);
    const p = this.waitForMsg(16);
    this.sendFrame(buildDataFrame(this.sid, 11, body));
    const reply = await p;
    return pbFirstNumber(reply, 1, 1) === 0;
  }

  async endGather(): Promise<{ ok: boolean; gatherInfo?: GatherStatusInfo }> {
    const p = this.waitForMsg(18);
    this.sendFrame(buildDataFrame(this.sid, 13, new Uint8Array(0)));
    const reply = await p;
    const result = pbFirstNumber(reply, 1, 1);
    const infoBytes = pbFirstBytes(reply, 10);
    return {
      ok: result === 0,
      gatherInfo: infoBytes ? decodeGatherInfo(infoBytes) : undefined,
    };
  }

  async interactFootprints(ownerAid: string): Promise<{
    result: number;
    pad: FootprintPadState;
    list: FootprintRow[];
  }> {
    const p = this.waitForMsg(42);
    this.sendFrame(buildDataFrame(this.sid, 36, pbVarint(1, BigInt(ownerAid))));
    const reply = await p;
    return {
      result: pbFirstNumber(reply, 1, 1),
      pad: decodeFootprintIcon(pbFirstBytes(reply, 2)),
      list: decodeFootprintList(reply),
    };
  }
}
