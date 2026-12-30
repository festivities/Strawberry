import type { PushNotification, SessionSocket } from './sessionWs';

/** Friend relation status codes (static-confirmed against Cherry internal/web/social.go). */
export const REL_RECEIVED = 0;
export const REL_FRIENDS = 1;
export const REL_SENT = 3;
export const REL_BLOCKED = 4;

export interface BuddyEntry {
  avatarNo: string;
  avatarName: string;
  buddyAvatarNo?: string;
  status: number;
  friendStatus: number;
  bot?: boolean;
  profileImageUrl?: string;
  obsProfileImagePath?: string;
  bg?: string;
  badgeIcon?: string;
}

export interface FriendSyncResult {
  friendsCount: number;
  buddyList: BuddyEntry[];
  bookmarks: string[];
}

export interface ChatRoomSummary {
  roomId: string;
  unreadCnt: number;
  lastMsg: string;
  lastMsgType: number;
  lastMsgTimeSec: number;
  lastMsgUserId: string;
  memberList: Array<{ userId: string }>;
}

export interface ChatUserInfo {
  avatarId: string;
  name: string;
  gender?: string;
  profileImageUrl?: string;
  obsProfileImagePath?: string;
  online?: boolean;
  friendStatus?: number;
}

export interface ChatRoomListResult {
  roomList: ChatRoomSummary[];
  userList: ChatUserInfo[];
  lastMsgTimeSec?: number;
}

export interface BadgeInfos {
  NEWS: number;
  CHAT: number;
  NFRD: number;
  IFRD: number;
  GIFT: number;
  POSTBOX: number;
  CSET: number;
  FACE: number;
  ROOM: number;
  ALERT: number;
}

export interface FriendSearchItem {
  avatarId: string;
  caricNickName: string;
  friendStatus: number;
  avatarCode?: string;
  profileImageUrl?: string;
  obsProfileImagePath?: string;
  bg?: string;
  online?: boolean;
}

export interface AvatarProfile {
  /** Footprints left in this player's Garden, all told. */
  footprints: number;
  craftLevel: number;
  userPlanet: number;
  avatarId: string;
  name: string;
  gender?: string;
  online?: boolean;
  bot?: boolean;
  useBrthYn?: boolean;
  friendStatus: number;
  friendOnlyVisit?: boolean;
  friendApplyYn?: boolean;
  friendsCount: number;
  diaryCount: number;
  guestBookCount: number;
  heartCount: number;
  haveHeart: boolean;
  heartReceivable: boolean;
  haveHeartBalance: number;
  intro?: string;
  badgeIcon?: string;
  avatarCode?: string;
  createdMs: number;
  /** The server's drawing of the whole avatar. */
  wholeBody?: string;
  isBirthday: boolean;
  circleId: number;
  circleName?: string;
  bg?: string;
  profileImageUrl?: string;
  obsProfileImagePath?: string;
}

export interface DirectMessage {
  senderId: string;
  msgSn: number;
  msgTimeSec: number;
  visible: boolean;
  unreadCnt: number;
  msgType: number;
  msg: string;
}

export interface RoomSyncPayload {
  offsetMsgSn: number;
  lastMsgSn: number;
  lastAckSn: number;
  peerAckMsgSn: number;
  memberList: Array<{
    userId: string;
    nickname: string;
    profileUrl?: string;
    deleted?: boolean;
    friend?: boolean;
  }>;
}

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function fetchFriendsSync(): Promise<FriendSyncResult> {
  const data = await jsonReq<{ result?: Partial<FriendSyncResult> }>('/v4/sync/friends/0');
  const r = data.result ?? {};
  return {
    friendsCount: r.friendsCount ?? 0,
    buddyList: Array.isArray(r.buddyList) ? r.buddyList : [],
    bookmarks: Array.isArray(r.bookmarks) ? r.bookmarks : [],
  };
}

export async function fetchChatRoomList(): Promise<ChatRoomListResult> {
  const data = await jsonReq<{ result?: Partial<ChatRoomListResult> }>('/v4/chat/roomlist/sync/0/0');
  const r = data.result ?? {};
  return {
    roomList: Array.isArray(r.roomList) ? r.roomList : [],
    userList: Array.isArray(r.userList) ? r.userList : [],
    lastMsgTimeSec: r.lastMsgTimeSec,
  };
}

export async function fetchBadgeInfos(): Promise<BadgeInfos> {
  const data = await jsonReq<{ result?: Partial<BadgeInfos> }>('/v4/badge/infos/');
  const r = data.result ?? {};
  return {
    NEWS: r.NEWS ?? 0,
    CHAT: r.CHAT ?? 0,
    NFRD: r.NFRD ?? 0,
    IFRD: r.IFRD ?? 0,
    GIFT: r.GIFT ?? 0,
    POSTBOX: r.POSTBOX ?? 0,
    CSET: r.CSET ?? 0,
    FACE: r.FACE ?? 0,
    ROOM: r.ROOM ?? 0,
    ALERT: r.ALERT ?? 0,
  };
}

export async function searchFriends(
  query: string,
  searchType: 'NICK' | 'CODE' = 'NICK',
): Promise<{ totalCount: number; items: FriendSearchItem[] }> {
  const data = await jsonReq<{ result?: { totalCount?: number; items?: FriendSearchItem[] } }>(
    '/v4/square/friends/search?page=0&size=20',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        country: '',
        searchType,
        caricNickName: query.trim(),
      }),
    },
  );
  return {
    totalCount: data.result?.totalCount ?? 0,
    items: Array.isArray(data.result?.items) ? data.result!.items! : [],
  };
}

export async function applyFriend(applyAvatarId: string): Promise<void> {
  await jsonReq('/v4/friend/apply/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ applyAvatarId }),
  });
}

export async function acceptFriend(aid: string): Promise<void> {
  await jsonReq(`/v4/friend/accept/${encodeURIComponent(aid)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
  });
}

export async function deferFriend(aid: string): Promise<void> {
  await jsonReq(`/v4/friend/defer/${encodeURIComponent(aid)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
  });
}

export async function removeFriends(aids: string[]): Promise<void> {
  await jsonReq('/v4/friend/remove/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(aids),
  });
}

export async function toggleFriendBookmark(aid: string, remove: boolean): Promise<void> {
  const path = remove
    ? `/v4/friend/bookmark/remove/${encodeURIComponent(aid)}`
    : `/v4/friend/bookmark/${encodeURIComponent(aid)}`;
  await jsonReq(path, { method: 'POST' });
}

export async function unblockFriend(aid: string): Promise<void> {
  await jsonReq(`/v4/chat/block/remove/${encodeURIComponent(aid)}`, { method: 'POST' });
}

export async function fetchProfile(aid: string): Promise<AvatarProfile> {
  const data = await jsonReq<{
    result?: Partial<AvatarProfile> & {
      wholeProfile?: string;
      created?: string | number;
      birthday?: boolean | string;
      myGardenAvatarInfo?: { level?: number; footprintCount?: number; userPlanet?: number };
    };
  }>(`/v4/profile/${encodeURIComponent(aid)}`);
  const r = data.result ?? {};
  return {
    avatarId: String(r.avatarId ?? aid),
    name: r.name ?? 'Avatar',
    gender: r.gender,
    online: Boolean(r.online),
    bot: Boolean(r.bot),
    useBrthYn: Boolean(r.useBrthYn),
    friendStatus: r.friendStatus ?? -1,
    friendOnlyVisit: Boolean(r.friendOnlyVisit),
    friendApplyYn: r.friendApplyYn !== false,
    friendsCount: r.friendsCount ?? 0,
    diaryCount: r.diaryCount ?? 0,
    guestBookCount: r.guestBookCount ?? 0,
    heartCount: r.heartCount ?? 0,
    haveHeart: Boolean(r.haveHeart),
    heartReceivable: Boolean(r.heartReceivable),
    haveHeartBalance: r.haveHeartBalance ?? 0,
    intro: r.intro ?? '',
    badgeIcon: r.badgeIcon || undefined,
    avatarCode: r.avatarCode,
    createdMs: Number(r.created) || 0,
    isBirthday: r.birthday === true || r.birthday === 'true',
    circleId: Number(r.circleId) || 0,
    circleName: r.circleName || undefined,
    bg: r.bg,
    profileImageUrl: r.profileImageUrl,
    footprints: r.myGardenAvatarInfo?.footprintCount ?? 0,
    craftLevel: r.myGardenAvatarInfo?.level ?? 1,
    userPlanet: r.myGardenAvatarInfo?.userPlanet ?? 0,
    // Without a photo: the server's own drawing of what the avatar wears now.
    obsProfileImagePath: r.obsProfileImagePath || (r.wholeProfile ? `/${r.wholeProfile}` : undefined),
    wholeBody: r.wholeProfile ? `/${r.wholeProfile}` : undefined,
  };
}

export async function sendHeart(targetAid: string): Promise<void> {
  const res = await fetch('/api/social/heart', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetAid }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Heart failed (HTTP ${res.status})`);
  }
  // One a day for each player: the server says when it did not count.
  if (!((await res.json()) as { sent?: boolean }).sent) throw new Error('Already gave a heart to this avatar.');
}

// ---------------------------------------------------------------------------
// 1:1 Direct Message Commands over Cherry :10123 LO (op=0x0A / 0x1A)
// Static-confirmed against Cherry internal/lpn/avatarchat.go.
// ---------------------------------------------------------------------------

export async function dmCreateRoom(
  ws: SessionSocket,
  selfAid: string,
  friendAid: string,
): Promise<string> {
  const reply = await ws.sendChatCmd<{ roomId?: string }>(1001, {
    memberList: [{ userId: selfAid }, { userId: friendAid }],
  });
  if (reply.resultCode !== 0 || !reply.payload?.roomId) {
    throw new Error(
      reply.resultCode === 402
        ? 'Check your friend status and re-enter the chat.'
        : `Unable to open chat room (code ${reply.resultCode}).`,
    );
  }
  return reply.payload.roomId;
}

export async function dmSyncRoom(ws: SessionSocket, roomId: string): Promise<RoomSyncPayload> {
  const reply = await ws.sendChatCmd<Partial<RoomSyncPayload>>(1006, { roomId });
  if (reply.resultCode !== 0 || !reply.payload) {
    throw new Error(`Room sync failed (code ${reply.resultCode}).`);
  }
  const p = reply.payload;
  return {
    offsetMsgSn: p.offsetMsgSn ?? 0,
    lastMsgSn: p.lastMsgSn ?? 0,
    lastAckSn: p.lastAckSn ?? 0,
    peerAckMsgSn: p.peerAckMsgSn ?? 0,
    memberList: Array.isArray(p.memberList) ? p.memberList : [],
  };
}

export async function dmGetMessages(
  ws: SessionSocket,
  roomId: string,
  startMsgSn: number,
  endMsgSn: number,
): Promise<DirectMessage[]> {
  if (endMsgSn < startMsgSn || endMsgSn <= 0) {
    return [];
  }
  const reply = await ws.sendChatCmd<{ msgList?: DirectMessage[] }>(3003, {
    roomId,
    startMsgSn,
    endMsgSn,
  });
  if (reply.resultCode !== 0) {
    throw new Error(`Load messages failed (code ${reply.resultCode}).`);
  }
  return Array.isArray(reply.payload?.msgList) ? reply.payload!.msgList! : [];
}

export async function dmSendMessage(
  ws: SessionSocket,
  roomId: string,
  msg: string,
): Promise<{ msgSn: number; msgTimeSec: number }> {
  const trimmed = msg.trim();
  if (!trimmed) {
    throw new Error('Just type what you want to say and press send.');
  }
  const reply = await ws.sendChatCmd<{ msgSn?: number; msgTimeSec?: number }>(3001, {
    roomId,
    msgType: 1,
    msg: trimmed,
  });
  if (reply.resultCode !== 0 || !reply.payload?.msgSn) {
    throw new Error(
      reply.resultCode === 402
        ? 'Check your friend status and re-enter the chat.'
        : `Send failed (code ${reply.resultCode}).`,
    );
  }
  return {
    msgSn: reply.payload.msgSn,
    msgTimeSec: reply.payload.msgTimeSec ?? Math.floor(Date.now() / 1000),
  };
}

export async function dmAckMessage(
  ws: SessionSocket,
  roomId: string,
  msgSn: number,
): Promise<void> {
  if (msgSn <= 0) return;
  await ws.sendChatCmd(3004, { roomId, msgSn });
}

export async function dmDeleteRoom(ws: SessionSocket, roomId: string): Promise<void> {
  const reply = await ws.sendChatCmd(1004, { roomId });
  if (reply.resultCode !== 0) {
    throw new Error(`Remove talk failed (code ${reply.resultCode}).`);
  }
}

// ---------------------------------------------------------------------------
// Pure Helpers (unit-tested in socialApi.test.ts)
// ---------------------------------------------------------------------------

/** Merges and deduplicates messages by msgSn, sorted ascending (oldest first). */
export function mergeMessages(
  existing: readonly DirectMessage[],
  incoming: readonly DirectMessage[],
): DirectMessage[] {
  const bySn = new Map<number, DirectMessage>();
  for (const m of existing) {
    bySn.set(m.msgSn, m);
  }
  for (const m of incoming) {
    bySn.set(m.msgSn, m);
  }
  return [...bySn.values()].sort((a, b) => a.msgSn - b.msgSn);
}

export interface ClassifiedPush {
  kind: 'chat_dm' | 'friend_request' | 'friend_accept' | 'heart' | 'other';
  title: string;
  text: string;
  senderAid?: string;
  roomId?: string;
  msgSn?: number;
  badgeInfo?: Record<string, number>;
}

export interface Maintenance {
  reason: string;
  duration: string;
}

/** The staff's maintenance popup (`lpn.BroadcastMaintPopup`), or null for any other push. */
export function maintenanceOf(push: PushNotification): Maintenance | null {
  const p = push.params as { displayType?: string; start?: string; end?: string; message?: { en?: string } } | undefined;
  if (push.catg !== 'maint' || p?.displayType !== 'POPUP') return null;
  return { reason: p.message?.en ?? '', duration: [p.start, p.end].map((ms) => clock(new Date(Number(ms)))).join(' ~\n') };
}

/** As `NaScheduleErrPopup::SetDuration` 0x200d638 writes it: noon is 12 PM, midnight 0 AM. */
function clock(d: Date): string {
  const h = d.getHours();
  const time = `${h > 12 ? h - 12 : h}:${String(d.getMinutes()).padStart(2, '0')} ${h > 11 ? 'PM' : 'AM'}`;
  return `${d.getFullYear() % 100}. ${d.getMonth() + 1}. ${d.getDate()}. ${time}`;
}

/** Classifies a Cherry :10123 op=0x1B push JSON payload into an actionable UI event. */
export function classifyPushNotification(
  push: PushNotification,
  fallbackTitle = 'LINE PLAY',
): ClassifiedPush {
  const params = push.params ?? {};
  const badgeInfo = params.badgeInfo;

  // 1:1 AvatarChat DM push (command 13001)
  if (push.catg === 'chat' && params.command === 13001) {
    const sndr = params.payload?.sndr ? String(params.payload.sndr) : push.sender;
    const msgSn = typeof params.payload?.msgSn === 'number' ? params.payload.msgSn : undefined;
    // Cherry sets msgid = "<roomId>-<msgSn>"
    let roomId = params.payload?.roomId;
    if (!roomId && typeof push.msgid === 'string') {
      const dash = push.msgid.lastIndexOf('-');
      if (dash > 0) {
        roomId = push.msgid.slice(0, dash);
      }
    }
    return {
      kind: 'chat_dm',
      title: 'Chat',
      text: push.content || 'You have a new message.',
      senderAid: sndr,
      roomId,
      msgSn,
      badgeInfo,
    };
  }

  if (push.catg === 'friend' || params.pType === 'FRR' || params.pType === 'FRA') {
    const isAccept = params.pType === 'FRA';
    return {
      kind: isAccept ? 'friend_accept' : 'friend_request',
      title: isAccept ? 'Friends' : 'Friend Request',
      text:
        push.content ||
        (isAccept ? 'Accepted your Friend Request.' : 'Sent you a Friend Request.'),
      senderAid: push.sender,
      badgeInfo,
    };
  }

  if (push.catg === 'heart' || params.pType === 'HTR' || params.pType === 'PHR') {
    return {
      kind: 'heart',
      title: 'Hearts',
      text: push.content || 'You received a Heart.',
      senderAid: push.sender,
      badgeInfo,
    };
  }

  return {
    kind: 'other',
    title: fallbackTitle,
    text: push.content || 'New notification',
    senderAid: push.sender,
    badgeInfo,
  };
}

export function formatChatTime(sec: number): string {
  if (!sec || sec <= 0) return '';
  const d = new Date(sec * 1000);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function resolveProfilePhotoUrl(
  obsProfileImagePath?: string,
  profileImageUrl?: string,
): string | null {
  if (obsProfileImagePath && obsProfileImagePath.startsWith('/')) {
    return obsProfileImagePath;
  }
  if (profileImageUrl) {
    if (profileImageUrl.startsWith('/')) {
      return profileImageUrl;
    }
    try {
      const u = new URL(profileImageUrl);
      if (u.pathname.startsWith('/lineplay/pr/') || u.pathname.startsWith('/img/')) {
        return u.pathname;
      }
    } catch {
      // Ignore malformed URL
    }
  }
  return null;
}
