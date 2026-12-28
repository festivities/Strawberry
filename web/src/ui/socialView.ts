import { soundEngine } from '../audio/soundEngine';
import type { PushNotification, SessionSocket } from '../net/sessionWs';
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
  fetchProfile,
  formatChatTime,
  mergeMessages,
  profileBgAsset,
  removeFriends,
  resolveProfilePhotoUrl,
  searchFriends,
  sendHeart,
  toggleFriendBookmark,
  type AvatarProfile,
  type BuddyEntry,
  type ChatRoomSummary,
  type ChatUserInfo,
  type DirectMessage,
  type FriendSearchItem,
} from '../net/socialApi';

import { officialAccounts, pinList, setPin, type Official, type Pin } from '../net/gameApi';
import { sendReport, unblockAvatar } from '../net/safety';
import { errorText, esc, icon, keepFocus } from './dom';
import { askBlock, reportAvatar } from './report';

type SocialSubTab = 'talks' | 'friends' | 'find';

export interface SocialControllerDeps {
  sessionWs: SessionSocket;
  onBack?: () => void;
  onOpenProfile?: (aid: string) => void;
  onBadgesChanged: () => void;
  onBalanceChanged: () => void;
  onVisitGarden?: (aid: string, name: string) => void;
  onDiary?: (aid: string, name: string) => void;
  onWishes?: (aid: string, name: string) => void;
  onWorn?: (aid: string, name: string) => void;
  onEditProfile?: () => void;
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

  private profileModal: AvatarProfile | null = null;
  private profileLoading = false;
  private profileBusy = false;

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
        this.profileModal = null;
      }
      this.render();
      void this.refreshAll();
    } else {
      this.render();
    }
  }

  unmount(): void {
    this.container = null;
  }

  reset(): void {
    this.mounted = false;
    this.selfAid = '';
    this.rooms = [];
    this.roomUsers.clear();
    this.buddies = [];
    this.bookmarks.clear();
    this.thread = null;
    this.profileModal = null;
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

  private peerInfo(aid: string): { name: string; photo: string | null; online: boolean } {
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
    this.profileModal = null;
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

  showTab(tab: 'talks' | 'friends'): void {
    this.subTab = tab;
  }

  async openProfile(aid: string): Promise<void> {
    if (this.deps.onOpenProfile) {
      this.deps.onOpenProfile(aid);
      return;
    }
    this.profileLoading = true;
    this.profileModal = null;
    this.notice = null;
    this.render();
    try {
      this.profileModal = await fetchProfile(aid);
    } catch (err) {
      this.setNotice('err', errorText(err));
    } finally {
      this.profileLoading = false;
      this.render();
    }
  }

  private async handleSendHeart(aid: string): Promise<void> {
    if (this.profileBusy) return;
    this.profileBusy = true;
    this.render();
    try {
      await sendHeart(aid);
      soundEngine.playSfx('heart');
      this.profileModal = await fetchProfile(aid);
      this.deps.onBalanceChanged();
      this.setNotice('ok', `You gave ${this.profileModal.name} a Heart.`);
    } catch (err) {
      this.setNotice('err', errorText(err));
    } finally {
      this.profileBusy = false;
      this.render();
    }
  }

  private async handleApplyFriend(aid: string): Promise<void> {
    try {
      await applyFriend(aid);
      this.setNotice('ok', 'Friend Request sent');
      if (this.profileModal?.avatarId === aid) {
        this.profileModal = await fetchProfile(aid).catch(() => this.profileModal);
      }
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
      if (this.profileModal?.avatarId === aid) {
        this.profileModal = await fetchProfile(aid).catch(() => this.profileModal);
      }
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

  private async handleRemoveFriend(aid: string): Promise<void> {
    try {
      await removeFriends([aid]);
      if (this.thread?.peerAid === aid) {
        this.thread = null;
      }
      this.profileModal = null;
      this.notice = null;
      await this.refreshAll();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private async handleToggleBookmark(aid: string): Promise<void> {
    const isMarked = this.bookmarks.has(aid);
    try {
      await toggleFriendBookmark(aid, isMarked);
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
                    <strong>${esc(info.name)}</strong>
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
                          <strong>${esc(b.avatarName)}</strong>
                          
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
                          <strong>${esc(b.avatarName)}</strong>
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
                          <strong>${esc(b.avatarName)}</strong>${starred ? '<em class="lp-new">Favorite</em>' : ''}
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

      const plain = (title: string, rows: Array<{ aid: string; name: string; photo: string | null; action?: string }>) =>
        rows.length === 0
          ? ''
          : `<div class="sb-list-heading">${title} ${rows.length}</div><div class="sb-social-list">${rows
              .map(
                (r) => `<div class="sb-friend-row"><button class="sb-friend-main" type="button" data-profile="${esc(r.aid)}">${this.renderAvatarCircle(r.name, r.photo)}<span class="sb-friend-info"><strong>${esc(r.name)}</strong></span></button><div class="sb-friend-actions">${r.action ?? ''}</div></div>`,
              )
              .join('')}</div>`;
      const pinSection = plain('My Pins', [...this.pins.values()].map((p) => ({ aid: p.avatarNo, name: p.avatarName, photo: resolveProfilePhotoUrl(p.obsProfileImageUrl) })));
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
      <aside class="sb-social-sidebar">
        <div class="sb-social-top">
          <header class="lp-sheet-head lp-head-cyan">
            <button id="social-btn-back" class="lp-head-btn lp-phone-only" type="button" aria-label="Back">${icon('common_top_back_x_01')}</button>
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
                  ${
                    !mine
                      ? this.renderAvatarCircle(active.peerName, active.peerPhoto, false)
                      : ''
                  }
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
      <section class="sb-chat-pane">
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

        <div class="sb-chat-messages">
          ${msgHtml}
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

  private renderProfileModal(): string {
    if (!this.profileLoading && !this.profileModal) return '';
    if (this.profileLoading) {
      return `
        <div class="sb-modal-backdrop" id="profile-modal-backdrop">
          <div class="sb-profile-modal">
            <div class="sb-profile-body">Loading</div>
          </div>
        </div>
      `;
    }
    const p = this.profileModal!;
    const photo = resolveProfilePhotoUrl(p.obsProfileImagePath, p.profileImageUrl);
    const isStarred = this.bookmarks.has(p.avatarId);
    const canHeart = p.avatarId !== this.selfAid && p.haveHeart && p.heartReceivable;

    const relActions =
      p.friendStatus === REL_FRIENDS
        ? `
          <button class="lp-btn lp-btn-blue lp-btn-sm" type="button" data-chat="${esc(p.avatarId)}">CHAT</button>
          <button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-visit-garden="${esc(p.avatarId)}" data-visit-name="${esc(p.name)}">Visit Gardens</button>
          <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-bookmark="${esc(p.avatarId)}">
            ${isStarred ? 'Remove Favorite' : 'Favorite'}
          </button>
          <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-remove-friend="${esc(p.avatarId)}">Remove</button>
        `
        : p.friendStatus === REL_BLOCKED
          ? `<button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-unblock="${esc(p.avatarId)}">Unblock</button>`
        : p.friendStatus === REL_RECEIVED
          ? `
            <button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-accept="${esc(p.avatarId)}">ACCEPT</button>
            <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-defer="${esc(p.avatarId)}">Decline</button>
          `
          : p.friendStatus === REL_SENT
            ? `<span class="sb-status-chip">Friend Request sent</span>`
            : `<button class="lp-btn lp-btn-coral lp-btn-sm" type="button" data-apply="${esc(p.avatarId)}">ADD FRIENDS</button>`;

    return `
      <div class="sb-modal-backdrop" id="profile-modal-backdrop">
        <div class="sb-profile-modal" role="dialog" aria-label="Avatar Profile">
          <div class="sb-profile-banner" style="background-image:url('${profileBgAsset(p.bg)}')">
            <button id="profile-modal-close" class="sb-modal-x" type="button" aria-label="Close">${icon('common_top_close_x_01')}</button>
            <div class="sb-profile-ava-wrap">
              ${this.renderAvatarCircle(p.name, photo, Boolean(p.online))}
            </div>
          </div>
          <div class="sb-profile-body">
            <h3>${esc(p.name)}</h3>
            <div class="sb-profile-sub">
              ${p.avatarCode ? `<span>Avatar Code ${esc(p.avatarCode)}</span>` : ''}
            </div>
            ${p.intro ? `<p class="sb-profile-intro">${esc(p.intro)}</p>` : ''}
            <div class="sb-profile-stats">
              <div><strong>${p.friendsCount}</strong><span>Friends</span></div>
              <div><strong>${p.heartCount}</strong><span>Hearts</span></div>
              <div><strong>${p.diaryCount}</strong><span>Diary</span></div>
            </div>
            <div class="sb-profile-actions">
              <button
                class="lp-btn lp-btn-coral lp-btn-sm"
                type="button"
                data-send-heart="${esc(p.avatarId)}"
                ${!canHeart || this.profileBusy ? 'disabled' : ''}
              >
                Give Hearts
              </button>
              <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-diary="${esc(p.avatarId)}">Diary</button>
              ${p.avatarId === this.selfAid ? '<button class="lp-btn lp-btn-green lp-btn-sm" type="button" data-edit-profile>Edit Profile</button>' : relActions}
              <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-wishes>Wish List</button>
              <button class="lp-btn lp-btn-white lp-btn-sm" type="button" data-worn>Worn items</button>
            </div>
            ${p.avatarId === this.selfAid ? '' : `<div class="lp-safety"><button class="lp-link" type="button" data-pin>${this.pins.has(p.avatarId) ? 'Unpin' : 'Pin'}</button><button class="lp-link" type="button" data-report>Report</button>${p.friendStatus === REL_BLOCKED ? '' : '<button class="lp-link" type="button" data-block>Block</button>'}</div>`}
          </div>
        </div>
      </div>
    `;
  }

  private render(): void {
    if (this.container) keepFocus(this.container, () => this.draw(this.container!));
  }

  private draw(container: HTMLElement): void {
    const threadOpen = Boolean(this.thread);
    container.innerHTML = `
      <div class="sb-social-shell" data-thread-open="${threadOpen}">
        ${this.renderLeftPane()}
        ${this.renderThreadPane()}
        ${this.renderProfileModal()}
      </div>
    `;
    this.bindEvents();
  }

  private bindEvents(): void {
    const root = this.container;
    if (!root) return;

    root.querySelector('[data-diary]')?.addEventListener('click', () => {
      const p = this.profileModal;
      if (p) this.deps.onDiary?.(p.avatarId, p.name);
    });
    root.querySelector('[data-edit-profile]')?.addEventListener('click', () => this.deps.onEditProfile?.());
    root.querySelector('[data-wishes]')?.addEventListener('click', () => {
      const p = this.profileModal;
      if (p) this.deps.onWishes?.(p.avatarId, p.name);
    });
    root.querySelector('[data-worn]')?.addEventListener('click', () => {
      const p = this.profileModal;
      if (p) this.deps.onWorn?.(p.avatarId, p.name);
    });
    const about = (run: (p: AvatarProfile) => Promise<unknown>) => () => {
      const p = this.profileModal;
      if (!p) return;
      void run(p)
        .then(() => Promise.all([this.openProfile(p.avatarId), this.refreshAll()]))
        .catch((err) => this.setNotice('err', errorText(err)));
    };
    root.querySelector('[data-report]')?.addEventListener('click', about((p) => reportAvatar(p.avatarId, p.name, (c) => sendReport(p.avatarId, { kind: 'chat' }, c))));
    root.querySelector('[data-block]')?.addEventListener('click', about((p) => askBlock(p.avatarId, p.name)));
    root.querySelector('[data-unblock]')?.addEventListener('click', about((p) => unblockAvatar(p.avatarId)));
    root.querySelectorAll<HTMLElement>('[data-unblock-row]').forEach((b) =>
      b.addEventListener('click', () => void unblockAvatar(b.dataset.unblockRow!).then(() => this.refreshAll(), (err) => this.setNotice('err', errorText(err)))),
    );
    root.querySelector('[data-pin]')?.addEventListener('click', about((p) => setPin(p.avatarId, !this.pins.has(p.avatarId))));
    root.querySelector('#dm-btn-report')?.addEventListener('click', () => {
      const t = this.thread;
      if (!t) return;
      const line = [...t.messages].reverse().find((m) => String(m.senderId) === t.peerAid)?.msgSn;
      void reportAvatar(t.peerAid, t.peerName, (c) => sendReport(t.peerAid, { kind: 'chat', line }, c)).then((blocked) => {
        if (!blocked) return;
        this.thread = null;
        void this.refreshAll();
      });
    });
    root.querySelector('#social-btn-back')?.addEventListener('click', () => {
      this.deps.onBack?.();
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
        if (aid) void this.openProfile(aid);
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

    root.querySelectorAll<HTMLButtonElement>('[data-remove-friend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.removeFriend;
        if (aid) void this.handleRemoveFriend(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-bookmark]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.bookmark;
        if (aid) void this.handleToggleBookmark(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-send-heart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.sendHeart;
        if (aid) void this.handleSendHeart(aid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-visit-garden]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.visitGarden;
        const name = btn.dataset.visitName || '';
        if (aid) {
          this.profileModal = null;
          this.deps.onVisitGarden?.(aid, name);
        }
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
      this.thread = null;
      this.threadMenuOpen = false;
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

    root.querySelector('#profile-modal-close')?.addEventListener('click', () => {
      this.profileModal = null;
      this.profileLoading = false;
      this.render();
    });
    root.querySelector('#profile-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.profileModal = null;
        this.profileLoading = false;
        this.render();
      }
    });
  }
}
