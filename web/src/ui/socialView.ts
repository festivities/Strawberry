import { soundEngine } from '../audio/soundEngine';
import { AvatarEngine, ClipClock, type AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
import { fetchAvatarInfo } from '../net/avatarApi';
import type { PushNotification, SessionSocket } from '../net/sessionWs';
import { withPreviewBase } from './closetLogic';
import {
  REL_BLOCKED,
  REL_FRIENDS,
  REL_RECEIVED,
  REL_SENT,
  acceptFriend,
  applyFriend,
  classifyPushNotification,
  deferFriend,
  dmAckMessage,
  dmCreateRoom,
  dmDeleteRoom,
  dmGetMessages,
  dmSendMessage,
  dmSyncRoom,
  fetchChatRoomList,
  fetchFriendsSync,
  formatChatTime,
  mergeMessages,
  resolveProfilePhotoUrl,
  searchFriends,
  type BuddyEntry,
  type ChatRoomSummary,
  type ChatUserInfo,
  type DirectMessage,
  type FriendSearchItem,
} from '../net/socialApi';

import { officialAccounts, pinList, type Official, type Pin } from '../net/gameApi';
import { sendReport, unblockAvatar } from '../net/safety';
import { badge, errorText, esc, icon, keepFocus } from './dom';
import { reportAvatar } from './report';

type SocialSubTab = 'talks' | 'friends' | 'find';

export interface SocialControllerDeps {
  sessionWs: SessionSocket;
  cdnHost: () => string;
  onBack: () => void;
  onOpenProfile: (aid: string) => void;
  onBadgesChanged: () => void;
}

interface ActiveThread {
  roomId: string;
  peerAid: string;
  peerName: string;
  peerPhoto: string | null;
  peerOnline: boolean;
  peerAckMsgSn: number;
  lastMsgSn: number;
  messages: DirectMessage[];
  loading: boolean;
}

function initialsOf(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  return clean.slice(0, 2).toUpperCase();
}

/**
 * 1:1 `AvatarChatRoom.plist` & `NaAvatarChatRoomLayer` (`InitUI` 0x17260fc, `ReloadChatTableViewForChangeViewSize`
 * 0x16da1b4, `_SetMyAvatarDisplay` 0x16db038, `_SetFriendAvatarDisplay` 0x170a04c [S]) geometry for `.lp-dm-body`
 * (the area between `L_TOP_UI` 46 pt and `LAYER_INPUT_WIN` 39 pt, `320×395 pt` on the `320×480` base screen):
 * - Avatars draw in a full-height unclipped overlay (`z = 2`) behind `.sb-chat-messages` (`z = 3`).
 * - Both feet anchors sit `posY = 62 - 39 = 23 pt` above the composer at `scale = 0.5 * pt`.
 * - `TABLEVIEW_CHAT` stops `165 - 39 = 126 pt` above the composer so both avatars stay uncovered and clickable while
 *   tall hats, wings, and action auras rise seamlessly behind the message bubbles with zero horizontal clipping.
 */
export interface DmStageLayout {
  pt: number;
  scale: number;
  leftX: number;
  rightX: number;
  footY: number;
  reserveBottom: number;
  hitWidth: number;
  hitHeight: number;
  hitBottom: number;
}

export function dmStageLayout(cssWidth: number, cssHeight: number): DmStageLayout {
  const pt = Math.min(cssWidth / 320, cssHeight / 395, 1.25);
  const scale = 0.5 * pt;
  const marginX = Math.min(Math.max(45 * pt, 45 * pt + Math.max(0, cssWidth - 320 * pt) * 0.28), 96 * pt);
  return {
    pt,
    scale,
    leftX: marginX,
    rightX: cssWidth - marginX,
    footY: cssHeight - 23 * pt,
    reserveBottom: Math.round(126 * pt),
    hitWidth: Math.round(74 * pt),
    hitHeight: Math.round(120 * pt),
    hitBottom: Math.round(6 * pt),
  };
}

export class SocialController {
  private readonly deps: SocialControllerDeps;
  private container: HTMLElement | null = null;
  private selfAid = '';
  private mounted = false;
  private unsubPush: (() => void) | null = null;

  private subTab: SocialSubTab = 'talks';
  private loadingList = false;
  private rooms: ChatRoomSummary[] = [];
  private roomUsers = new Map<string, ChatUserInfo>();
  private buddies: BuddyEntry[] = [];
  private bookmarks = new Set<string>();
  /** My Pins: players kept at hand, friends or not. */
  private pins = new Map<string, Pin>();
  private officials: Official[] = [];

  private searchQuery = '';
  private searchType: 'NICK' | 'CODE' = 'NICK';
  private searchResults: FriendSearchItem[] = [];
  private searchBusy = false;
  private searchPerformed = false;

  private thread: ActiveThread | null = null;
  private threadMenuOpen = false;
  private draft = '';
  private sending = false;

  // 1:1 `AvatarChatRoom.plist` live standing avatars (`L_L_AVATAR_POS` peer, `L_R_AVATAR_POS` self)
  private dmEngine: AvatarEngine | null = null;
  private dmAvatars = new Map<string, AvatarAppearance | null>();
  private dmPeerClock = new ClipClock();
  private dmSelfClock = new ClipClock();
  private dmRafId = 0;
  private dmStageEl: HTMLElement | null = null;
  private dmCanvas: HTMLCanvasElement | null = null;
  private dmLayoutKey = '';
  private dmLayoutBody: HTMLElement | null = null;

  private notice: { kind: 'ok' | 'err'; text: string } | null = null;

  constructor(deps: SocialControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string): void {
    const changedUser = this.selfAid !== selfAid;
    this.container = container;
    this.selfAid = selfAid;

    if (!this.unsubPush) {
      this.unsubPush = this.deps.sessionWs.onPush((push) => {
        void this.handlePush(push);
      });
    }

    if (!this.mounted || changedUser) {
      this.mounted = true;
      if (changedUser) {
        this.rooms = [];
        this.roomUsers.clear();
        this.buddies = [];
        this.bookmarks.clear();
        this.thread = null;
      }
      this.render();
      void this.refreshAll();
    } else {
      this.render();
    }
    void this.ensureDmAvatar(this.selfAid);
  }

  unmount(): void {
    this.stopDmAvatarLoop();
    this.container = null;
  }

  reset(): void {
    this.stopDmAvatarLoop();
    this.dmEngine = null;
    this.dmAvatars.clear();
    this.dmStageEl = null;
    this.dmCanvas = null;
    this.dmLayoutKey = '';
    this.dmLayoutBody = null;
    this.mounted = false;
    this.selfAid = '';
    this.rooms = [];
    this.roomUsers.clear();
    this.buddies = [];
    this.bookmarks.clear();
    this.thread = null;
    this.draft = '';
    this.notice = null;
    if (this.unsubPush) {
      this.unsubPush();
      this.unsubPush = null;
    }
  }

  /** Jump directly into a DM room or friend chat from a push toast banner. */
  async openFromPush(roomId?: string, senderAid?: string): Promise<void> {
    this.subTab = 'talks';
    await this.refreshAll();
    if (roomId) {
      const existing = this.rooms.find((r) => r.roomId === roomId);
      const peerAid =
        senderAid ||
        existing?.memberList.find((m) => m.userId !== this.selfAid)?.userId ||
        '';
      if (peerAid) {
        await this.openThreadByRoom(roomId, peerAid);
        return;
      }
    }
    if (senderAid) {
      await this.openChatWithFriend(senderAid);
    }
  }

  private setNotice(kind: 'ok' | 'err', text: string): void {
    this.notice = { kind, text };
    this.render();
  }

  async refreshAll(): Promise<void> {
    if (!this.selfAid) return;
    this.loadingList = true;
    this.render();
    try {
      const [roomData, friendData, pins, officials] = await Promise.all([

        fetchChatRoomList(),
        fetchFriendsSync(),
        pinList().catch(() => []),
        officialAccounts().catch(() => []),
      ]);
      this.officials = officials;
      this.pins = new Map(pins.map((p) => [p.avatarNo, p]));
      this.rooms = [...roomData.roomList].sort(
        (a, b) => (b.lastMsgTimeSec || 0) - (a.lastMsgTimeSec || 0),
      );
      this.roomUsers.clear();
      for (const u of roomData.userList) {
        this.roomUsers.set(String(u.avatarId), u);
      }
      this.buddies = friendData.buddyList.filter((b) => b.status >= 0);
      this.bookmarks = new Set(friendData.bookmarks.map(String));
    } catch (err) {
      this.notice = {
        kind: 'err',
        text: errorText(err),
      };
    } finally {
      this.loadingList = false;
      this.render();
      this.deps.onBadgesChanged();
    }
  }

  private peerInfo(aid: string): { name: string; photo: string | null; online: boolean; badgeIcon?: string } {
    const u = this.roomUsers.get(aid);
    const b = this.buddies.find((x) => String(x.avatarNo) === aid);
    const name = u?.name || b?.avatarName || 'Avatar';
    const photo = resolveProfilePhotoUrl(
      u?.obsProfileImagePath ?? b?.obsProfileImagePath,
      u?.profileImageUrl ?? b?.profileImageUrl,
    );
    return {
      name,
      photo,
      badgeIcon: b?.badgeIcon,
      online: Boolean(u?.online),
    };
  }

  private async handlePush(push: PushNotification): Promise<void> {
    if (!this.selfAid) return;
    const classified = classifyPushNotification(push);

    if (classified.kind === 'chat_dm') {
      const active = this.thread;
      const matchesActive =
        active &&
        ((classified.roomId && active.roomId === classified.roomId) ||
          (classified.senderAid && active.peerAid === classified.senderAid));

      if (matchesActive && active && this.deps.sessionWs.isConnected()) {
        try {
          const fromSn = Math.max(1, active.lastMsgSn + 1);
          const toSn = Math.max(fromSn, classified.msgSn ?? fromSn);
          const fresh = await dmGetMessages(this.deps.sessionWs, active.roomId, fromSn, toSn);
          if (fresh.length > 0) {
            active.messages = mergeMessages(active.messages, fresh);
            active.lastMsgSn = Math.max(
              active.lastMsgSn,
              ...fresh.map((m) => m.msgSn),
            );
            await dmAckMessage(this.deps.sessionWs, active.roomId, active.lastMsgSn).catch(
              () => {},
            );
          }
          this.render();
          this.scrollMessagesToBottom();
        } catch {
          // Fall back to full refresh below
        }
      }
      await this.refreshAll();
      return;
    }

    if (classified.kind === 'friend_request' || classified.kind === 'friend_accept') {
      await this.refreshAll();
    } else if (classified.kind === 'heart') {
      this.deps.onBadgesChanged();
    }
  }

  private async openChatWithFriend(friendAid: string): Promise<void> {
    if (!this.deps.sessionWs.isConnected()) {
      this.setNotice('err', 'Connecting to the server... Please wait.');
      return;
    }
    this.notice = null;
    try {
      const existing = this.rooms.find((r) =>
        r.memberList.some((m) => String(m.userId) === friendAid),
      );
      const roomId =
        existing?.roomId || (await dmCreateRoom(this.deps.sessionWs, this.selfAid, friendAid));
      this.subTab = 'talks';
      await this.openThreadByRoom(roomId, friendAid);
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private async openThreadByRoom(roomId: string, peerAid: string): Promise<void> {
    if (!this.deps.sessionWs.isConnected()) {
      this.setNotice('err', 'Unstable network connection. Please wait a while.');
      return;
    }
    const info = this.peerInfo(peerAid);
    this.threadMenuOpen = false;
    this.thread = {
      roomId,
      peerAid,
      peerName: info.name,
      peerPhoto: info.photo,
      peerOnline: info.online,
      peerAckMsgSn: 0,
      lastMsgSn: 0,
      messages: [],
      loading: true,
    };
    this.notice = null;
    this.dmPeerClock.reset();
    void this.ensureDmAvatar(this.selfAid);
    void this.ensureDmAvatar(peerAid);
    this.render();

    try {
      const synced = await dmSyncRoom(this.deps.sessionWs, roomId);
      if (!this.thread || this.thread.roomId !== roomId) return;

      const peerMember = synced.memberList.find((m) => String(m.userId) !== this.selfAid);
      if (peerMember?.nickname) {
        this.thread.peerName = peerMember.nickname;
      }
      this.thread.peerAckMsgSn = synced.peerAckMsgSn;
      this.thread.lastMsgSn = synced.lastMsgSn;

      if (synced.lastMsgSn > 0) {
        const startSn = Math.max(synced.offsetMsgSn + 1, synced.lastMsgSn - 199, 1);
        const msgs = await dmGetMessages(this.deps.sessionWs, roomId, startSn, synced.lastMsgSn);
        if (!this.thread || this.thread.roomId !== roomId) return;
        this.thread.messages = mergeMessages([], msgs);
        if (synced.lastMsgSn > synced.lastAckSn) {
          await dmAckMessage(this.deps.sessionWs, roomId, synced.lastMsgSn).catch(() => {});
          // Clear unread badge in local room list immediately
          const r = this.rooms.find((x) => x.roomId === roomId);
          if (r) r.unreadCnt = 0;
          this.deps.onBadgesChanged();
        }
      }
      this.thread.loading = false;
      this.render();
      this.scrollMessagesToBottom();
    } catch (err) {
      if (this.thread && this.thread.roomId === roomId) {
        this.thread.loading = false;
      }
      this.setNotice('err', errorText(err));
    }
  }

  private async handleSend(): Promise<void> {
    const active = this.thread;
    const text = this.draft.trim();
    if (!active || !text || this.sending) return;
    if (text.length > 500) {
      this.setNotice('err', 'Messages can be up to 500 characters.');
      return;
    }
    this.sending = true;
    this.notice = null;
    this.render();
    try {
      const sent = await dmSendMessage(this.deps.sessionWs, active.roomId, text);
      soundEngine.playSfx('chat');
      this.draft = '';
      const msg: DirectMessage = {
        senderId: this.selfAid,
        msgSn: sent.msgSn,
        msgTimeSec: sent.msgTimeSec,
        visible: true,
        unreadCnt: 1,
        msgType: 1,
        msg: text,
      };
      active.messages = mergeMessages(active.messages, [msg]);
      active.lastMsgSn = Math.max(active.lastMsgSn, sent.msgSn);
      this.render();
      this.scrollMessagesToBottom();
      // Update talk list summary in background
      void this.refreshAll();
    } catch (err) {
      this.setNotice('err', errorText(err));
    } finally {
      this.sending = false;
      this.render();
      const input = this.container?.querySelector<HTMLInputElement>('#dm-composer-input');
      input?.focus();
    }
  }

  private async handleDeleteActiveRoom(): Promise<void> {
    const active = this.thread;
    if (!active) return;
    try {
      await dmDeleteRoom(this.deps.sessionWs, active.roomId);
      this.thread = null;
      this.notice = null;
      await this.refreshAll();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private async handleSearch(): Promise<void> {
    const q = this.searchQuery.trim();
    if (!q) return;
    this.searchBusy = true;
    this.notice = null;
    this.render();
    try {
      const res = await searchFriends(q, this.searchType);
      this.searchResults = res.items.filter((x) => String(x.avatarId) !== this.selfAid);
      this.searchPerformed = true;
    } catch (err) {
      this.setNotice('err', errorText(err));
    } finally {
      this.searchBusy = false;
      this.render();
    }
  }

  /** Opens (or creates) the 1:1 chat thread with a friend (`ProfilePopup` CHAT button). */
  async openChatWith(friendAid: string): Promise<void> {
    if (!this.rooms.length) await this.refreshAll();
    await this.openChatWithFriend(friendAid);
  }

  /** Shows a list; a thread left open would hide it on phones. */
  showTab(tab: 'talks' | 'friends'): void {
    this.subTab = tab;
    this.closeThread();
  }

  /** Removed or blocked: the thread with them closes. */
  dropThread(aid: string): void {
    if (this.thread?.peerAid === aid) this.closeThread();
  }

  private closeThread(): void {
    this.stopDmAvatarLoop();
    this.thread = null;
    this.threadMenuOpen = false;
  }

  private async ensureDmAvatar(aid: string): Promise<void> {
    if (!aid || this.dmAvatars.has(aid)) return;
    this.dmAvatars.set(aid, null);
    try {
      const info = await fetchAvatarInfo(aid);
      const animal = (info.gender ?? 'FEMALE').toUpperCase() === 'ANIMAL';
      const codes = withPreviewBase(
        (info.items ?? []).map((i) => i.cd),
        info.gender,
      );
      const dyeByCode = new Map(
        (info.items ?? [])
          .filter((i) => i.colorAndTransparencies && i.colorAndTransparencies.length > 0)
          .map((i) => [i.cd, i.colorAndTransparencies!]),
      );
      const appearance: AvatarAppearance = {
        animal,
        skin: skinNumber(info.skin),
        items: codes.map((code) => ({ code, dyes: dyeByCode.get(code) })),
        facingRight: aid !== this.selfAid,
        animation: 'idle',
      };
      this.dmAvatars.set(aid, appearance);
      if (this.thread && (aid === this.selfAid || aid === this.thread.peerAid)) {
        this.startDmAvatarLoop();
      }
    } catch {
      this.dmAvatars.delete(aid);
    }
  }

  private stopDmAvatarLoop(): void {
    if (this.dmRafId) {
      cancelAnimationFrame(this.dmRafId);
      this.dmRafId = 0;
    }
  }

  /**
   * 1:1 `NaAvatarChatRoomLayer::_SetFriendAvatarDisplay` (0x170a04c) & `_SetMyAvatarDisplay` (0x16db038) [S]:
   * renders both full-body live animated avatars at the bottom of the 1:1 chat room (`L_L_AVATAR_POS` peer facing right,
   * `L_R_AVATAR_POS` self facing left, scale `GetUIImageFactor() * 0.5`).
   */
  private mountDmStage(root: HTMLElement): void {
    const slot = root.querySelector<HTMLElement>('#dm-avatar-stage-slot');
    const active = this.thread;
    if (!slot || !active) {
      this.stopDmAvatarLoop();
      return;
    }
    if (!this.dmStageEl || !this.dmCanvas) {
      const el = document.createElement('div');
      el.className = 'lp-dm-stage';
      el.innerHTML = `
        <canvas class="lp-dm-canvas" aria-hidden="true"></canvas>
        <button class="lp-dm-avatar-hit is-left" type="button" data-dm-avatar="peer"></button>
        <button class="lp-dm-avatar-hit is-right" type="button" data-dm-avatar="self"></button>
      `;
      this.dmStageEl = el;
      this.dmCanvas = el.querySelector<HTMLCanvasElement>('.lp-dm-canvas');
      el.querySelector('[data-dm-avatar="peer"]')?.addEventListener('click', () => {
        if (this.thread) {
          soundEngine.playSfx('click');
          this.deps.onOpenProfile(this.thread.peerAid);
        }
      });
      el.querySelector('[data-dm-avatar="self"]')?.addEventListener('click', () => {
        if (this.selfAid) {
          soundEngine.playSfx('click');
          this.deps.onOpenProfile(this.selfAid);
        }
      });
    }
    const leftBtn = this.dmStageEl.querySelector<HTMLButtonElement>('[data-dm-avatar="peer"]');
    const rightBtn = this.dmStageEl.querySelector<HTMLButtonElement>('[data-dm-avatar="self"]');
    if (leftBtn) leftBtn.setAttribute('aria-label', `${active.peerName} profile`);
    if (rightBtn) rightBtn.setAttribute('aria-label', 'My profile');
    slot.replaceWith(this.dmStageEl);
    this.dmLayoutKey = '';
    this.dmLayoutBody = null;
    this.syncDmStageLayout();
    this.startDmAvatarLoop();
  }

  private syncDmStageLayout(): DmStageLayout | null {
    const canvas = this.dmCanvas;
    const stage = this.dmStageEl;
    if (!canvas || !stage) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const layout = dmStageLayout(rect.width, rect.height);
    const body = stage.parentElement;
    const key = `${Math.round(rect.width)}x${Math.round(rect.height)}`;
    if (key !== this.dmLayoutKey || body !== this.dmLayoutBody) {
      this.dmLayoutKey = key;
      this.dmLayoutBody = body;
      if (body) body.style.setProperty('--dm-reserve', `${layout.reserveBottom}px`);
      const leftBtn = stage.querySelector<HTMLButtonElement>('[data-dm-avatar="peer"]');
      const rightBtn = stage.querySelector<HTMLButtonElement>('[data-dm-avatar="self"]');
      const place = (btn: HTMLButtonElement | null, cx: number) => {
        if (!btn) return;
        const left = Math.max(0, Math.min(rect.width - layout.hitWidth, Math.round(cx - layout.hitWidth / 2)));
        btn.style.left = `${left}px`;
        btn.style.bottom = `${layout.hitBottom}px`;
        btn.style.width = `${layout.hitWidth}px`;
        btn.style.height = `${layout.hitHeight}px`;
      };
      place(leftBtn, layout.leftX);
      place(rightBtn, layout.rightX);
    }
    return layout;
  }

  private startDmAvatarLoop(): void {
    if (this.dmRafId || !this.dmCanvas || !this.thread) return;
    if (!this.dmEngine) this.dmEngine = new AvatarEngine();
    const engine = this.dmEngine;
    engine.setCdnHost(this.deps.cdnHost());

    const tick = (now: number) => {
      const canvas = this.dmCanvas;
      const active = this.thread;
      if (!canvas || !canvas.isConnected || !active) {
        this.dmRafId = 0;
        return;
      }
      const layout = this.syncDmStageLayout();
      if (layout) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const scale = layout.scale * dpr;
          const leftX = layout.leftX * dpr;
          const rightX = layout.rightX * dpr;
          const footY = layout.footY * dpr;

          const peerLook = this.dmAvatars.get(active.peerAid);
          if (peerLook) {
            const look: AvatarAppearance = { ...peerLook, facingRight: true, animation: 'idle' };
            look.animationStart = this.dmPeerClock.sync(engine.activeClipKey(look), now);
            engine.setAppearance(look);
            engine.draw(ctx, now, leftX, footY, scale);
          }
          const selfLook = this.dmAvatars.get(this.selfAid);
          if (selfLook) {
            const look: AvatarAppearance = { ...selfLook, facingRight: false, animation: 'idle' };
            look.animationStart = this.dmSelfClock.sync(engine.activeClipKey(look), now);
            engine.setAppearance(look);
            engine.draw(ctx, now, rightX, footY, scale);
          }
        }
      }
      this.dmRafId = requestAnimationFrame(tick);
    };
    this.dmRafId = requestAnimationFrame(tick);
  }

  private async handleApplyFriend(aid: string): Promise<void> {
    try {
      await applyFriend(aid);
      this.setNotice('ok', 'Friend Request sent');
      await this.refreshAll();
      if (this.searchPerformed && this.searchQuery.trim()) {
        await this.handleSearch();
      }
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private async handleAcceptFriend(aid: string): Promise<void> {
    try {
      await acceptFriend(aid);
      this.setNotice('ok', 'Approved the friend request.');
      await this.refreshAll();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private async handleDeferFriend(aid: string): Promise<void> {
    try {
      await deferFriend(aid);
      this.setNotice('ok', 'Friend request saved.');
      await this.refreshAll();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private scrollMessagesToBottom(): void {
    requestAnimationFrame(() => {
      const box = this.container?.querySelector<HTMLElement>('.sb-chat-messages');
      if (box) {
        box.scrollTop = box.scrollHeight;
      }
    });
  }

  private renderAvatarCircle(name: string, photo: string | null, online = false): string {
    return `
      <span class="sb-ava-circle">
        ${
          photo
            ? `<img src="${esc(photo)}" alt="" onerror="this.remove()" />`
            : `<span class="sb-ava-initials">${esc(initialsOf(name))}</span>`
        }
        ${online ? '<span class="sb-ava-online"></span>' : ''}
      </span>
    `;
  }

  private renderLeftPane(): string {
    const totalUnread = this.rooms.reduce((sum, r) => sum + (r.unreadCnt || 0), 0);
    const incomingReqs = this.buddies.filter((b) => b.status === REL_RECEIVED);
    const sentReqs = this.buddies.filter((b) => b.status === REL_SENT);
    const accepted = this.buddies
      .filter((b) => b.status === REL_FRIENDS)
      .sort((a, b) => {
        const aStar = this.bookmarks.has(String(a.avatarNo)) ? 0 : 1;
        const bStar = this.bookmarks.has(String(b.avatarNo)) ? 0 : 1;
        if (aStar !== bStar) return aStar - bStar;
        return a.avatarName.localeCompare(b.avatarName);
      });

    let bodyHtml = '';
    if (this.subTab === 'talks') {
      if (this.rooms.length === 0) {
        bodyHtml = `
          <div class="sb-social-empty lp-chat-empty">
            <img src="/ui_assets/UIImage_hd/chatting_list_no_contents.png" alt="" onerror="this.remove()" />
            <strong>No messages.</strong>
          </div>
        `;
      } else {
        bodyHtml = `<div class="sb-social-list">${this.rooms
          .map((r) => {
            const peerAid =
              r.memberList.find((m) => String(m.userId) !== this.selfAid)?.userId ?? '';
            const info = this.peerInfo(String(peerAid));
            const active = this.thread?.roomId === r.roomId;
            return `
              <button class="sb-talk-row" type="button" data-room="${esc(r.roomId)}" data-peer="${esc(String(peerAid))}" data-active="${active}">
                ${this.renderAvatarCircle(info.name, info.photo, info.online)}
                <span class="sb-talk-meta">
                  <span class="sb-talk-top">
                    <strong>${badge(info.badgeIcon)}${esc(info.name)}</strong>
                    <span class="sb-talk-time">${esc(formatChatTime(r.lastMsgTimeSec))}</span>
                  </span>
                  <span class="sb-talk-preview">
                    <span>${esc(r.lastMsg || 'Start chatting!')}</span>
                    ${r.unreadCnt > 0 ? `<span class="sb-badge-pill">${r.unreadCnt > 99 ? '99+' : r.unreadCnt}</span>` : ''}
                  </span>
                </span>
              </button>
            `;
          })
          .join('')}</div>`;
      }
    } else if (this.subTab === 'friends') {
      const reqSection =
        incomingReqs.length > 0
          ? `
            <div class="sb-list-heading">Requests ${incomingReqs.length}</div>
            <div class="sb-social-list">
              ${incomingReqs
                .map((b) => {
                  const aid = String(b.avatarNo);
                  const photo = resolveProfilePhotoUrl(b.obsProfileImagePath, b.profileImageUrl);
                  return `
                    <div class="sb-friend-row">
                      <button class="sb-friend-main" type="button" data-profile="${esc(aid)}">
                        ${this.renderAvatarCircle(b.avatarName, photo)}
                        <span class="sb-friend-info">
                          <strong>${badge(b.badgeIcon)}${esc(b.avatarName)}</strong>
                          
                        </span>
                      </button>
                      <div class="sb-friend-actions">
                        <button class="lp-btn lp-btn-green lp-btn-xs" type="button" data-accept="${esc(aid)}">ACCEPT</button>
                        <button class="lp-btn lp-btn-white lp-btn-xs" type="button" data-defer="${esc(aid)}">Decline</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : '';

      const sentSection =
        sentReqs.length > 0
          ? `
            <div class="sb-list-heading">Friend Request sent ${sentReqs.length}</div>
            <div class="sb-social-list">
              ${sentReqs
                .map((b) => {
                  const aid = String(b.avatarNo);
                  const photo = resolveProfilePhotoUrl(b.obsProfileImagePath, b.profileImageUrl);
                  return `
                    <div class="sb-friend-row">
                      <button class="sb-friend-main" type="button" data-profile="${esc(aid)}">
                        ${this.renderAvatarCircle(b.avatarName, photo)}
                        <span class="sb-friend-info">
                          <strong>${badge(b.badgeIcon)}${esc(b.avatarName)}</strong>
                          <span>Waiting</span>
                        </span>
                      </button>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : '';

      const friendsSection =
        accepted.length === 0
          ? `
            <div class="sb-social-empty">
              ${icon('home_380_icon_friends')}
              <strong>No friends yet :(</strong>
              <p>Go to 'Add Friends' to find new friends!</p>
            </div>
          `
          : `
            <div class="sb-list-heading">No. of Friends ${accepted.length}</div>
            <div class="sb-social-list">
              ${accepted
                .map((b) => {
                  const aid = String(b.avatarNo);
                  const info = this.peerInfo(aid);
                  const starred = this.bookmarks.has(aid);
                  return `
                    <div class="sb-friend-row">
                      <button class="sb-friend-main" type="button" data-profile="${esc(aid)}">
                        ${this.renderAvatarCircle(b.avatarName, info.photo, info.online)}
                        <span class="sb-friend-info">
                          <strong>${badge(b.badgeIcon)}${esc(b.avatarName)}</strong>${starred ? '<em class="lp-new">Favorite</em>' : ''}
                        </span>
                      </button>
                      <div class="sb-friend-actions">
                        <button class="lp-btn lp-btn-blue lp-btn-xs" type="button" data-chat="${esc(aid)}">Chat</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `;

      const plain = (title: string, rows: Array<{ aid: string; name: string; photo: string | null; badgeIcon?: string; action?: string }>) =>
        rows.length === 0
          ? ''
          : `<div class="sb-list-heading">${title} ${rows.length}</div><div class="sb-social-list">${rows
              .map(
                (r) => `<div class="sb-friend-row"><button class="sb-friend-main" type="button" data-profile="${esc(r.aid)}">${this.renderAvatarCircle(r.name, r.photo)}<span class="sb-friend-info"><strong>${badge(r.badgeIcon)}${esc(r.name)}</strong></span></button><div class="sb-friend-actions">${r.action ?? ''}</div></div>`,
              )
              .join('')}</div>`;
      const pinSection = plain('My Pins', [...this.pins.values()].map((p) => ({ aid: p.avatarNo, name: p.avatarName, badgeIcon: p.badgeIcon, photo: resolveProfilePhotoUrl(p.obsProfileImageUrl) })));
      const blockedSection = plain(
        'Blocked',
        this.buddies
          .filter((b) => b.status === REL_BLOCKED)
          .map((b) => ({ aid: String(b.avatarNo), name: b.avatarName, photo: null, action: `<button class="lp-btn lp-btn-white lp-btn-xs" type="button" data-unblock-row="${esc(String(b.avatarNo))}">Unblock</button>` })),
      );
      bodyHtml = `${reqSection}${sentSection}${pinSection}${friendsSection}${blockedSection}`;
    } else {
      bodyHtml = `
        <form id="social-search-form" class="sb-search-bar">
          <select id="social-search-type" class="sb-select" aria-label="Search type">
            <option value="NICK" ${this.searchType === 'NICK' ? 'selected' : ''}>Avatar Name</option>
            <option value="CODE" ${this.searchType === 'CODE' ? 'selected' : ''}>Avatar Code</option>
          </select>
          <input
            id="social-search-input"
            class="sb-input"
            type="text"
            maxlength="32"
            value="${esc(this.searchQuery)}"
            placeholder="${this.searchType === 'CODE' ? 'Enter Avatar Code' : 'Enter Avatar Name'}"
          />
          <button class="lp-btn lp-btn-green lp-btn-xs" type="submit" ${this.searchBusy ? 'disabled' : ''}>
            SEARCH
          </button>
        </form>
        ${
          !this.searchPerformed
            ? this.officials.length
              ? `<div class="sb-list-heading">Official</div><div class="sb-social-list">${this.officials.map((o) => `<div class="sb-friend-row"><button class="sb-friend-main" type="button" data-profile="${esc(o.avatarId)}">${this.renderAvatarCircle(o.avatarName, resolveProfilePhotoUrl(o.obsProfileImagePath))}<span class="sb-friend-info"><strong>${esc(o.avatarName)}</strong></span></button></div>`).join('')}</div>`
              : `<div class="sb-social-empty">
                 <strong>Search Friends</strong>
               </div>`
            : this.searchResults.length === 0
              ? `<div class="sb-social-empty">
                   <strong>No search results found.</strong>
                 </div>`
              : `<div class="sb-social-list">
                   ${this.searchResults
                     .map((item) => {
                       const aid = String(item.avatarId);
                       const photo = resolveProfilePhotoUrl(
                         item.obsProfileImagePath,
                         item.profileImageUrl,
                       );
                       const actionBtn =
                         item.friendStatus === REL_FRIENDS
                           ? `<button class="lp-btn lp-btn-blue lp-btn-xs" type="button" data-chat="${esc(aid)}">Chat</button>`
                           : item.friendStatus === REL_RECEIVED
                             ? `<button class="lp-btn lp-btn-green lp-btn-xs" type="button" data-accept="${esc(aid)}">ACCEPT</button>`
                             : item.friendStatus === REL_SENT
                               ? `<span class="sb-status-chip">Waiting</span>`
                               : `<button class="lp-btn lp-btn-coral lp-btn-xs" type="button" data-apply="${esc(aid)}">ADD</button>`;
                       return `
                         <div class="sb-friend-row">
                           <button class="sb-friend-main" type="button" data-profile="${esc(aid)}">
                             ${this.renderAvatarCircle(item.caricNickName, photo, Boolean(item.online))}
                             <span class="sb-friend-info">
                               <strong>${esc(item.caricNickName)}</strong>
                               <span>${esc(item.avatarCode ?? '')}</span>
                             </span>
                           </button>
                           <div class="sb-friend-actions">${actionBtn}</div>
                         </div>
                       `;
                     })
                     .join('')}
                 </div>`
        }
      `;
    }

    return `
      <aside class="sb-social-sidebar lp-theme-chat" data-tab="${this.subTab}">
        <div class="sb-social-top">
          <header class="lp-sheet-head lp-head-cyan">
            <button id="social-btn-back" class="lp-head-btn" type="button" aria-label="Back"><img src="/ui_assets/UIImage_hd/common_top_back_x_01.png" alt="" /></button>
            <h2>${this.subTab === 'talks' ? 'CHAT' : this.subTab === 'friends' ? 'FRIENDS' : 'ADD FRIENDS'}</h2>
            ${
              this.subTab === 'talks'
                ? `<button id="social-btn-friendslist" class="lp-head-btn lp-head-right" type="button" aria-label="Friends"><img src="/ui_assets/UIImage_hd/chat_btn_friendslist.png" alt="" /></button>`
                : `<button id="social-btn-refresh" class="lp-head-btn lp-head-right" type="button" aria-label="Refresh" ${this.loadingList ? 'disabled' : ''}>${icon('myroom_ic_random')}</button>`
            }
          </header>
          <div class="sb-social-tabs">
            <button class="sb-subtab" type="button" data-social-tab="talks" data-active="${this.subTab === 'talks'}">
              Chat ${totalUnread > 0 ? `<span class="sb-tab-dot">${totalUnread}</span>` : ''}
            </button>
            <button class="sb-subtab" type="button" data-social-tab="friends" data-active="${this.subTab === 'friends'}">
              Friends ${incomingReqs.length > 0 ? `<span class="sb-tab-dot">${incomingReqs.length}</span>` : ''}
            </button>
            <button class="sb-subtab" type="button" data-social-tab="find" data-active="${this.subTab === 'find'}">
              Add friends
            </button>
          </div>
        </div>
        ${
          this.notice
            ? `<div class="sb-notice" data-kind="${this.notice.kind}">${esc(this.notice.text)}</div>`
            : ''
        }
        <div class="sb-social-scroll">
          ${bodyHtml}
        </div>
      </aside>
    `;
  }

  private renderThreadPane(): string {
    const active = this.thread;
    if (!active) {
      return `
        <section class="sb-chat-pane sb-chat-pane-empty">
          <div class="sb-social-empty">
            ${icon('home_380_icon_chat')}
            <strong>Start chatting!</strong>
          </div>
        </section>
      `;
    }

    const msgHtml = active.loading
      ? `<div class="sb-chat-status">Loading</div>`
      : active.messages.length === 0
        ? `<div class="sb-chat-status">Start chatting!</div>`
        : active.messages
            .map((m) => {
              const mine = String(m.senderId) === this.selfAid;
              const isRead = mine && (active.peerAckMsgSn >= m.msgSn || m.unreadCnt === 0);
              return `
                <div class="sb-msg-row" data-mine="${mine}">
                  <div class="sb-msg-col">
                    <div class="sb-msg-bubble">${esc(m.msg)}</div>
                    <div class="sb-msg-meta">
                      ${isRead ? '<span class="sb-msg-read">Read</span>' : ''}
                      <span>${esc(formatChatTime(m.msgTimeSec))}</span>
                    </div>
                  </div>
                </div>
              `;
            })
            .join('');

    return `
      <section class="sb-chat-pane lp-dm-pane">
        <header class="sb-chat-head">
          <button id="dm-btn-back" class="lp-chat-head-btn sb-mobile-only" type="button" aria-label="Back"><img src="/ui_assets/UIImage_hd/chatting_btn_back.png" alt="" /></button>
          <button class="sb-chat-peer" type="button" data-profile="${esc(active.peerAid)}">
            ${this.renderAvatarCircle(active.peerName, active.peerPhoto, active.peerOnline)}
            <span>
              <strong>${esc(active.peerName)}</strong>
            </span>
          </button>
          <div class="sb-chat-head-actions">
            <button id="dm-btn-setting" class="lp-chat-head-btn" type="button" aria-label="Chat settings" aria-expanded="${this.threadMenuOpen}"><img src="/ui_assets/UIImage_hd/chatting_btn_setting.png" alt="" /></button>
            ${
              this.threadMenuOpen
                ? `<div class="lp-chat-menu" role="menu">
                     <button type="button" data-profile="${esc(active.peerAid)}">Profile</button>
                     <button id="dm-btn-report" type="button">Report</button>
                     <button id="dm-btn-delete-room" type="button">Delete chat</button>
                   </div>`
                : ''
            }
          </div>
        </header>

        <div class="lp-dm-body">
          <div class="lp-dm-gra" aria-hidden="true"></div>
          <div id="dm-avatar-stage-slot"></div>
          <div class="sb-chat-messages" data-keep="dm-${esc(active.roomId)}">
            ${msgHtml}
          </div>
        </div>

        <form id="dm-composer-form" class="sb-chat-composer">
          <input
            id="dm-composer-input"
            class="sb-input"
            type="text"
            maxlength="500"
            autocomplete="off"
            value="${esc(this.draft)}"
            placeholder="Write a message"
          />
          <button class="lp-chat-send" type="submit" ${this.sending ? 'disabled' : ''}>
            Send
          </button>
        </form>
      </section>
    `;
  }

  private render(): void {
    if (this.container) keepFocus(this.container, () => this.draw(this.container!));
  }

  private draw(container: HTMLElement): void {
    const threadOpen = Boolean(this.thread);
    if (this.dmStageEl?.isConnected) {
      this.dmStageEl.remove();
    }
    container.innerHTML = `
      <div class="sb-social-shell" data-thread-open="${threadOpen}">
        ${this.renderLeftPane()}
        ${this.renderThreadPane()}
      </div>
    `;
    this.mountDmStage(container);
    this.bindEvents();
  }

  private bindEvents(): void {
    const root = this.container;
    if (!root) return;

    root.querySelectorAll<HTMLElement>('[data-unblock-row]').forEach((b) =>
      b.addEventListener('click', () => void unblockAvatar(b.dataset.unblockRow!).then(() => this.refreshAll(), (err) => this.setNotice('err', errorText(err)))),
    );
    root.querySelector('#dm-btn-report')?.addEventListener('click', () => {
      const t = this.thread;
      if (!t) return;
      this.threadMenuOpen = false;
      this.render();
      const line = [...t.messages].reverse().find((m) => String(m.senderId) === t.peerAid)?.msgSn;
      void reportAvatar(t.peerAid, t.peerName, (c) => sendReport(t.peerAid, { kind: 'chat', line }, c)).then((blocked) => {
        if (!blocked) return;
        this.dropThread(t.peerAid);
        void this.refreshAll();
      });
    });
    root.querySelector('#social-btn-back')?.addEventListener('click', () => {
      this.deps.onBack();
    });
    root.querySelector('#social-btn-friendslist')?.addEventListener('click', () => {
      this.subTab = 'friends';
      this.render();
    });
    root.querySelector('#social-btn-refresh')?.addEventListener('click', () => {
      void this.refreshAll();
    });
    root.querySelector('#dm-btn-setting')?.addEventListener('click', () => {
      this.threadMenuOpen = !this.threadMenuOpen;
      this.render();
    });
    root.querySelector('.sb-chat-pane')?.addEventListener('click', (e) => {
      if (!this.threadMenuOpen || (e.target as Element).closest('.sb-chat-head-actions')) return;
      this.threadMenuOpen = false;
      this.render();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-social-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.socialTab as SocialSubTab | undefined;
        if (next) {
          this.subTab = next;
          this.render();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('.sb-talk-row').forEach((row) => {
      row.addEventListener('click', () => {
        const roomId = row.dataset.room;
        const peerAid = row.dataset.peer;
        if (roomId && peerAid) {
          void this.openThreadByRoom(roomId, peerAid);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.chat;
        if (aid) void this.openChatWithFriend(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.profile;
        if (!aid) return;
        this.threadMenuOpen = false;
        this.render();
        this.deps.onOpenProfile(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-apply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.apply;
        if (aid) void this.handleApplyFriend(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.accept;
        if (aid) void this.handleAcceptFriend(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-defer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.defer;
        if (aid) void this.handleDeferFriend(aid);
      });
    });

    const searchForm = root.querySelector<HTMLFormElement>('#social-search-form');
    const searchInput = root.querySelector<HTMLInputElement>('#social-search-input');
    const searchTypeSel = root.querySelector<HTMLSelectElement>('#social-search-type');
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
    });
    searchTypeSel?.addEventListener('change', () => {
      this.searchType = searchTypeSel.value === 'CODE' ? 'CODE' : 'NICK';
    });
    searchForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSearch();
    });

    root.querySelector('#dm-btn-back')?.addEventListener('click', () => {
      this.closeThread();
      this.render();
    });

    root.querySelector('#dm-btn-delete-room')?.addEventListener('click', () => {
      this.threadMenuOpen = false;
      void this.handleDeleteActiveRoom();
    });

    const compInput = root.querySelector<HTMLInputElement>('#dm-composer-input');
    compInput?.addEventListener('input', () => {
      this.draft = compInput.value;
    });
    root.querySelector<HTMLFormElement>('#dm-composer-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSend();
    });

  }
}
