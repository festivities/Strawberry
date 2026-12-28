import {
  pbAllBytes,
  pbBytes,
  pbConcat,
  pbFirstBigInt,
  pbFirstBytes,
  pbFirstNumber,
  pbFirstString,
  pbString,
  pbVarint,
} from './proto';

/**
 * Live Room Party (LPNP, `:10000` Agent 4) gateway client over Strawberry's `/ws/gateway`.
 * Static-confirmed [S] against Cherry internal/lpn/roomparty.go.
 * Bridge injects sessionKey (#1) and aid (#2) server-side on cr_login_req (msgid=0).
 */

const ROOM_PARTY_AGENT = 4;
const PARTY_OPEN_BYTE1 = ((ROOM_PARTY_AGENT - 1) << 3) | 1; // 0x19
const PARTY_DATA_BYTE1 = ((ROOM_PARTY_AGENT - 1) << 3) | 0; // 0x18

export const PARTY_SPAWN_TX = 8;
export const PARTY_SPAWN_TY = 4;

export function roomTileToPx(tx: number, ty: number, tileSize = 12): { px: number; py: number } {
  return {
    px: 40 * (tx - ty + tileSize),
    py: 20 * (tileSize * 2 - 1 - tx - ty),
  };
}

export function roomPxToTile(px: number, py: number, tileSize = 12): { tx: number; ty: number } {
  const diff = px / 40 - tileSize; // tx - ty
  const sum = tileSize * 2 - 1 - py / 20; // tx + ty
  return {
    tx: 0.5 * (sum + diff),
    ty: 0.5 * (sum - diff),
  };
}

export interface PartyMoveState {
  curX: number;
  curY: number;
  targetX: number;
  targetY: number;
  dir: number;
  action: number;
}

export interface PartyMemberInfo {
  aid: string;
  name: string;
  gender: 'FEMALE' | 'MALE' | 'ANIMAL';
  skin: string;
  /** Path of the worn badge's picture; empty without one. */
  badgeIcon: string;
  itemCodes: string[];
  move: PartyMoveState;
}

export interface PartyPetInfo {
  ownerAid: string;
  petId: string;
  name: string;
  code: string;
  /** Where it is, for the host's own; a guest's comes in with the guest. */
  at: { px: number; py: number } | null;
  rideable: boolean;
  riding: boolean;
}

/** `LPNP::PetMoveInfo` [S] 0x2629624. */
export interface PartyPetMove {
  owner: string;
  id: string;
  /** World px a second. */
  speed: number;
  /** `action` is the place of the clip in the pet's own list. */
  move: PartyMoveState;
}

export interface PartyChatMessage {
  aid: string;
  serial: number;
  text: string;
  at: number;
}

export interface RoomPartyCallbacks {
  onStatus: (status: 'disconnected' | 'connecting' | 'live' | 'error', detail?: string) => void;
  onEnter: (hostAid: string, maxFloors: number, floor: number) => void;
  onEnterRefused: (reason: string) => void;
  onFloorRoster: (members: PartyMemberInfo[], pets: PartyPetInfo[], floor: number) => void;
  onFloorAdd: (member: PartyMemberInfo, pets: PartyPetInfo[]) => void;
  onFloorDel: (aid: string) => void;
  onRoomEnded: (reason: string) => void;
  onMemberMove: (aid: string, move: PartyMoveState) => void;
  onChat: (msg: PartyChatMessage) => void;
  onAction: (aid: string, actionType: number) => void;
  onInvitePush: (hostAid: string) => void;
  onInviteResult: (invitedAids: string[], failedAids: string[]) => void;
  onBow: (srcAid: string, dstAid: string) => void;
  onPetMove: (move: PartyPetMove) => void;
  onPetPose: (owner: string, id: string, clip: number, dir: number) => void;
  /** `ok` is false when the server lets nobody get on that pet. */
  onPetRide: (ok: boolean, owner: string, petId: string, on: boolean) => void;
}

function buildPartyOpen(sid: Uint8Array): Uint8Array {
  const f = new Uint8Array(10);
  f[0] = 0x47; // 'G'
  f[1] = PARTY_OPEN_BYTE1;
  f.set(sid, 2);
  return f;
}

function buildPartyData(sid: Uint8Array, msgid: number, body: Uint8Array = new Uint8Array(0)): Uint8Array {
  const f = new Uint8Array(12 + body.length);
  f[0] = 0x47;
  f[1] = PARTY_DATA_BYTE1;
  f.set(sid, 2);
  f[10] = (msgid >> 8) & 0xff;
  f[11] = msgid & 0xff;
  f.set(body, 12);
  return f;
}

export function encodePartyMove(m: PartyMoveState): Uint8Array {
  return pbConcat(
    pbVarint(1, Math.max(0, Math.round(m.curX))),
    pbVarint(2, Math.max(0, Math.round(m.curY))),
    pbVarint(3, Math.max(0, Math.round(m.targetX))),
    pbVarint(4, Math.max(0, Math.round(m.targetY))),
    pbVarint(5, m.dir),
    pbVarint(6, m.action),
  );
}

export function decodePartyMove(buf: Uint8Array | null): PartyMoveState {
  if (!buf) {
    const def = roomTileToPx(PARTY_SPAWN_TX, PARTY_SPAWN_TY);
    return { curX: def.px, curY: def.py, targetX: def.px, targetY: def.py, dir: 0, action: 1 };
  }
  const curX = pbFirstNumber(buf, 1, 640);
  const curY = pbFirstNumber(buf, 2, 220);
  return {
    curX,
    curY,
    targetX: pbFirstNumber(buf, 3, curX),
    targetY: pbFirstNumber(buf, 4, curY),
    dir: pbFirstNumber(buf, 5, 0),
    action: pbFirstNumber(buf, 6, 1),
  };
}

export function decodePartyPlayer(buf: Uint8Array): PartyMemberInfo | null {
  const aid = pbFirstBigInt(buf, 1, 0n).toString();
  if (aid === '0') return null;
  const av = pbFirstBytes(buf, 2);
  const name = av ? pbFirstString(av, 3, 'Avatar') : 'Avatar';
  const rawGender = av ? pbFirstString(av, 4, 'FEMALE') : 'FEMALE';
  const gender: 'FEMALE' | 'MALE' | 'ANIMAL' =
    rawGender === 'MALE' || rawGender === 'ANIMAL' ? rawGender : 'FEMALE';
  const skin = av ? pbFirstString(av, 10) : '';
  const itemCodes: string[] = [];
  if (av) {
    for (const it of pbAllBytes(av, 5)) {
      const cd = pbFirstString(it, 1, '');
      if (cd) itemCodes.push(cd);
    }
  }
  const move = decodePartyMove(pbFirstBytes(buf, 3));
  return { aid, name, gender, skin, badgeIcon: av ? pbFirstString(av, 12) : '', itemCodes, move };
}

export function decodePartyPets(listBytes: Uint8Array[]): PartyPetInfo[] {
  const out: PartyPetInfo[] = [];
  for (const p of listBytes) {
    const ownerAid = pbFirstBigInt(p, 1, 0n).toString();
    const petId = pbFirstBigInt(p, 2, 0n).toString();
    const feat = pbFirstBytes(p, 3);
    const mv = pbFirstBytes(p, 4);
    const name = feat ? pbFirstString(feat, 3, 'Pet') : 'Pet';
    const code = feat ? pbFirstString(feat, 4, '') : '';
    const move = decodePartyMove(mv);
    const rideable = pbFirstNumber(p, 9, 0) !== 0;
    if (petId !== '0') {
      out.push({ ownerAid, petId, name, code, at: mv ? { px: move.targetX, py: move.targetY } : null, rideable, riding: pbFirstNumber(p, 13, 0) !== 0 });
    }
  }
  return out;
}

export class RoomPartyClient {
  private ws: WebSocket | null = null;
  private sid = new Uint8Array([0x00, 0x01, 0x00, 0x01, 0x00, 0x65, 0x00, 0x01]);
  private loggedIn = false;
  private hostAid = '';
  private currentFloor = 1;
  private readonly cb: RoomPartyCallbacks;

  constructor(cb: RoomPartyCallbacks) {
    this.cb = cb;
  }

  isLive(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.loggedIn;
  }

  connectAndEnter(hostAid: string, floor = 1): void {
    this.hostAid = hostAid;
    this.currentFloor = floor;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.loggedIn) {
      this.sendEnter(hostAid);
      return;
    }
    this.disconnect(false);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/gateway`;
    this.cb.onStatus('connecting', 'Connecting to Room Party…');

    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      ws.send(buildPartyOpen(this.sid));
    });

    ws.addEventListener('message', (evt) => {
      if (!(evt.data instanceof ArrayBuffer)) return;
      this.handleFrame(new Uint8Array(evt.data));
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) {
        this.ws = null;
        this.loggedIn = false;
        this.cb.onStatus('disconnected');
      }
    });

  }

  disconnect(sendExit = true): void {
    if (sendExit && this.ws && this.ws.readyState === WebSocket.OPEN && this.loggedIn) {
      try {
        this.ws.send(buildPartyData(this.sid, 3)); // cr_room_exit_req
      } catch {
        // Ignore send errors on teardown
      }
    }
    this.loggedIn = false;
    if (this.ws) {
      try {
        this.ws.close(1000, 'leave room party');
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

  private sendEnter(hostAid: string): void {
    let hostBig = 0n;
    try {
      hostBig = BigInt(hostAid);
    } catch {
      return;
    }
    if (hostBig <= 0n) return;
    this.sendFrame(buildPartyData(this.sid, 1, pbVarint(1, hostBig)));
  }

  switchFloor(floor: number): void {
    this.currentFloor = floor;
    if (!this.isLive()) return;
    this.sendFrame(buildPartyData(this.sid, 24, pbVarint(1, floor)));
  }

  sendMove(move: PartyMoveState): void {
    if (!this.isLive()) return;
    this.sendFrame(buildPartyData(this.sid, 8, pbBytes(1, encodePartyMove(move))));
  }

  sendChat(text: string): boolean {
    const clean = text.trim();
    if (!clean || !this.isLive()) return false;
    this.sendFrame(buildPartyData(this.sid, 9, pbString(1, clean)));
    return true;
  }

  sendAction(actionType: number, dir = 0): void {
    if (!this.isLive()) return;
    const act = pbConcat(pbVarint(1, actionType), pbVarint(2, dir));
    this.sendFrame(buildPartyData(this.sid, 10, pbBytes(1, act)));
  }

  sendPetMove({ id, speed, move }: Omit<PartyPetMove, 'owner'>): void {
    if (!this.isLive()) return;
    const info = pbConcat(pbVarint(1, BigInt(id)), pbVarint(2, Math.round(speed)), pbBytes(3, encodePartyMove(move)));
    this.sendFrame(buildPartyData(this.sid, 21, pbBytes(1, info)));
  }

  sendPetPose(id: string, clip: number, dir: number): void {
    if (!this.isLive()) return;
    this.sendFrame(buildPartyData(this.sid, 22, pbConcat(pbVarint(1, BigInt(id)), pbBytes(2, pbConcat(pbVarint(1, clip), pbVarint(2, dir))))));
  }

  sendPetRide(id: string, on: boolean): void {
    if (this.isLive()) this.sendFrame(buildPartyData(this.sid, 27, pbConcat(pbVarint(1, BigInt(id)), pbVarint(2, on ? 1 : 0))));
  }

  inviteFriends(aids: string[]): void {
    if (!this.isLive() || aids.length === 0) return;
    const parts: Uint8Array[] = [];
    for (const a of aids) {
      try {
        const n = BigInt(a);
        if (n > 0n) parts.push(pbVarint(1, n));
      } catch {
        // Skip invalid aid
      }
    }
    if (parts.length > 0) {
      this.sendFrame(buildPartyData(this.sid, 7, pbConcat(...parts)));
    }
  }

  endParty(): void {
    if (!this.isLive()) return;
    this.sendFrame(buildPartyData(this.sid, 4, pbVarint(2, 1)));
  }

  sendReport(body: Uint8Array): void {
    if (this.isLive()) this.sendFrame(buildPartyData(this.sid, 13, body)); // cr_report_chat, no reply
  }

  sendBow(targetAid: string): void {
    if (!this.isLive()) return;
    try {
      const n = BigInt(targetAid);
      if (n > 0n) this.sendFrame(buildPartyData(this.sid, 17, pbVarint(1, n)));
    } catch {
      // Ignore
    }
  }

  private handleFrame(frame: Uint8Array): void {
    if (frame.length < 10 || frame[0] !== 0x47) return;
    const agent = (frame[1] >> 3) + 1;
    const subtype = frame[1] & 7;
    if (agent !== ROOM_PARTY_AGENT) return;

    if (subtype === 1) {
      // Open-control ack → send cr_login_req (msgid=0; bridge stamps sessionKey+aid)
      this.sendFrame(buildPartyData(this.sid, 0));
      return;
    }

    if (subtype !== 0 || frame.length < 12) return;
    const msgid = (frame[10] << 8) | frame[11];
    const body = frame.subarray(12);

    switch (msgid) {
      case 0: {
        // rc_login_res
        this.loggedIn = true;
        if (this.hostAid) {
          this.sendEnter(this.hostAid);
        }
        break;
      }
      case 5: {
        // rc_room_enter_res
        const res = pbFirstNumber(body, 1, 1);
        const host = pbFirstBigInt(body, 2, 0n).toString();
        const maxFloors = pbFirstNumber(body, 5, 2) || 2;
        const formerFloor = pbFirstNumber(body, 6, this.currentFloor) || this.currentFloor;
        if (res !== 0 && res !== 6) {
          const msg =
            res === 3
              ? 'The party in progress has ended.'
              : res === 2
                ? "The invitation period for this room party has ended."
                : 'Now all rooms are full, please wait and try again.';
          this.cb.onEnterRefused(msg);
          return;
        }
        this.currentFloor = res === 6 ? formerFloor : this.currentFloor;
        this.cb.onEnter(host || this.hostAid, maxFloors, this.currentFloor);
        const spawn = roomTileToPx(PARTY_SPAWN_TX, PARTY_SPAWN_TY);
        const mv = encodePartyMove({
          curX: spawn.px,
          curY: spawn.py,
          targetX: spawn.px,
          targetY: spawn.py,
          dir: 0,
          action: 1,
        });
        this.sendFrame(
          buildPartyData(this.sid, 5, pbConcat(pbBytes(1, mv), pbVarint(2, this.currentFloor))),
        );
        break;
      }
      case 28: {
        // rc_floor_enter_res
        const res = pbFirstNumber(body, 1, 1);
        const floor = pbFirstNumber(body, 2, this.currentFloor);
        if (res === 0) {
          this.currentFloor = floor;
          const spawn = roomTileToPx(PARTY_SPAWN_TX, PARTY_SPAWN_TY);
          const mv = encodePartyMove({
            curX: spawn.px,
            curY: spawn.py,
            targetX: spawn.px,
            targetY: spawn.py,
            dir: 0,
            action: 1,
          });
          this.sendFrame(
            buildPartyData(this.sid, 25, pbConcat(pbVarint(1, floor), pbBytes(2, mv))),
          );
        }
        break;
      }
      case 29: {
        // rc_floor_relaystart_res (full floor roster including self + pets)
        const members: PartyMemberInfo[] = [];
        for (const pBytes of pbAllBytes(body, 2)) {
          const m = decodePartyPlayer(pBytes);
          if (m) members.push(m);
        }
        const pets = decodePartyPets(pbAllBytes(body, 3));
        const floor = pbFirstNumber(body, 4, this.currentFloor) || this.currentFloor;
        this.cb.onStatus('live');
        this.cb.onFloorRoster(members, pets, floor);
        break;
      }
      case 30: {
        // rc_floor_adduser_all
        const pBytes = pbFirstBytes(body, 1);
        const m = pBytes ? decodePartyPlayer(pBytes) : null;
        const pets = decodePartyPets(pbAllBytes(body, 2));
        if (m) this.cb.onFloorAdd(m, pets);
        break;
      }
      case 31: {
        // rc_floor_deluser_all
        const aid = pbFirstBigInt(body, 1, 0n).toString();
        if (aid !== '0') this.cb.onFloorDel(aid);
        break;
      }
      case 2: {
        // rc_room_deluser_all (reason 2 = host ended party / kicked)
        const aid = pbFirstBigInt(body, 1, 0n).toString();
        const reason = pbFirstNumber(body, 2, 0);
        if (reason === 2) {
          this.cb.onRoomEnded('The host has ended the Room Party.');
        } else if (aid !== '0') {
          this.cb.onFloorDel(aid);
        }
        break;
      }
      case 11: {
        // rc_player_move_all
        const aid = pbFirstBigInt(body, 1, 0n).toString();
        const mv = decodePartyMove(pbFirstBytes(body, 2));
        if (aid !== '0') this.cb.onMemberMove(aid, mv);
        break;
      }
      case 12: {
        // rc_common_chat_all
        const aid = pbFirstBigInt(body, 1, 0n).toString();
        const serial = pbFirstNumber(body, 2, 0);
        const text = pbFirstString(body, 3, '');
        if (aid !== '0' && text) {
          this.cb.onChat({ aid, serial, text, at: Date.now() });
        }
        break;
      }
      case 13: {
        // rc_player_action_all
        const aid = pbFirstBigInt(body, 1, 0n).toString();
        const actBytes = pbFirstBytes(body, 2);
        const actType = actBytes ? pbFirstNumber(actBytes, 1, 0) : 0;
        if (aid !== '0' && actType > 0) this.cb.onAction(aid, actType);
        break;
      }
      case 7: {
        // rc_friend_invite_res
        const okAids: string[] = [];
        const failAids: string[] = [];
        // Repeated varints field 1 (ok) / field 2 (failed)
        const okSingle = pbFirstBigInt(body, 1, 0n);
        if (okSingle > 0n) okAids.push(okSingle.toString());
        const failSingle = pbFirstBigInt(body, 2, 0n);
        if (failSingle > 0n) failAids.push(failSingle.toString());
        this.cb.onInviteResult(okAids, failAids);
        break;
      }
      case 9: {
        // rc_friend_invite_push
        const host = pbFirstBigInt(body, 1, 0n).toString();
        if (host !== '0') this.cb.onInvitePush(host);
        break;
      }
      case 25: {
        // rc_pet_move_all
        for (const info of pbAllBytes(body, 2)) {
          this.cb.onPetMove({ owner: pbFirstBigInt(body, 1, 0n).toString(), id: pbFirstBigInt(info, 1, 0n).toString(), speed: pbFirstNumber(info, 2, 50), move: decodePartyMove(pbFirstBytes(info, 3)) });
        }
        break;
      }
      case 26: {
        // rc_pet_action_all
        const act = pbFirstBytes(body, 3);
        if (act) this.cb.onPetPose(pbFirstBigInt(body, 1, 0n).toString(), pbFirstBigInt(body, 2, 0n).toString(), pbFirstNumber(act, 1, 0), pbFirstNumber(act, 2, 0));
        break;
      }
      case 35:
        // rc_pet_ride_res
        this.cb.onPetRide(pbFirstNumber(body, 1, 0) === 0, pbFirstBigInt(body, 2, 0n).toString(), pbFirstBigInt(body, 3, 0n).toString(), pbFirstNumber(body, 4, 0) !== 0);
        break;
      case 21: {
        // rc_quest_archive_all (bow)
        const src = pbFirstBigInt(body, 2, 0n).toString();
        const dst = pbFirstBigInt(body, 3, 0n).toString();
        if (src !== '0' && dst !== '0') this.cb.onBow(src, dst);
        break;
      }
    }
  }
}
