import { soundEngine, squareThemeBgm } from '../audio/soundEngine';
import { sendHeart } from '../net/socialApi';
import {
  SQUARE_ENTER_FULL,
  SQUARE_ENTER_OK,
  SQUARE_ENTER_UNAVAILABLE,
  SquareClient,
  WHISPER_ERR_BUSY,
  WHISPER_ERR_NOT_FOUND,
  WHISPER_ERR_NOT_PAIRED,
  WHISPER_STEP_CANCEL,
  WHISPER_STEP_CONNECT,
  WHISPER_STEP_DECLINE,
  WHISPER_STEP_DISCONNECT,
  WHISPER_STEP_NONE,
  WHISPER_STEP_RECEIVE,
  type SquareChatEvent,
  type SquareEnterInfo,
  type SquareHighFiveEvent,
  type SquarePlayer,
  type SquarePlayerProfile,
  type SquareThemeInfo,
  type SquareWhisperEvent,
} from '../net/squareWs';
import { resolveAssetUrl } from '../net/urls';
import { SquareRenderer, type SquareActorEntity } from '../world/squareRenderer';

export interface SquareControllerDeps {
  cdnHost: () => string;
  onBalanceChanged: () => void;
  onVisitGarden: (aid: string, name?: string) => void;
  onVisitRoom: (aid: string, name?: string) => void;
}

interface ChatLogItem {
  aid: string;
  name: string;
  text: string;
  isWhisper: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function themeEmoji(themeId: number): string {
  switch (themeId) {
    case 1:
      return '🏙️';
    case 3:
      return '☕';
    case 4:
      return '👗';
    case 5:
      return '🐾';
    case 6:
      return '🏝️';
    case 8:
      return '🗼';
    case 10:
      return '🏰';
    case 12:
      return '🎉';
    case 13:
      return '🌶️';
    case 15:
      return '🎀';
    case 16:
      return '🌳';
    case 17:
      return '🎤';
    case 18:
      return '⚽';
    case 19:
    case 20:
      return '🌹';
    case 23:
      return '❄️';
    case 24:
      return '🧜';
    case 25:
      return '🦸';
    case 26:
      return '🎂';
    case 27:
      return '🪩';
    default:
      return '✨';
  }
}

export class SquareController {
  private readonly deps: SquareControllerDeps;
  private container: HTMLElement | null = null;
  private renderer: SquareRenderer | null = null;
  private client: SquareClient | null = null;

  private selfAid = '';
  private selfName = '';

  private wsStatus: 'disconnected' | 'connecting' | 'ready' | 'error' = 'disconnected';
  private themes: SquareThemeInfo[] = [];
  private activeTheme: SquareThemeInfo | null = null;
  private activeEnter: SquareEnterInfo | null = null;
  private inSquare = false;
  private pickerOpen = true;
  private codeInput = '';

  private players = new Map<string, SquarePlayer>();
  private roomCap = 20;
  private highFiveTargets = new Set<string>();
  private highFiveCount = 0;

  // Private 1:1 Whisper state
  private whisperPartnerAid = '';
  private whisperPartnerName = '';
  private whisperPendingOutAid = '';
  private incomingWhisper: { aid: string; name: string } | null = null;
  private chatMode: 'public' | 'whisper' = 'public';
  private chatDraft = '';
  private chatLog: ChatLogItem[] = [];

  private rosterModalOpen = false;
  private actorPopup: SquareActorEntity | null = null;
  private notice: { kind: 'ok' | 'err'; text: string } | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: SquareControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string, selfName: string): void {
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || `Avatar #${selfAid}`;

    this.container.innerHTML = `
      <div class="sb-sq-root">
        <canvas id="sb-sq-canvas" class="sb-sq-canvas"></canvas>
        <div id="sb-sq-overlay" class="sb-sq-overlay"></div>
      </div>
    `;

    const canvas = this.container.querySelector('#sb-sq-canvas') as HTMLCanvasElement;
    this.renderer = new SquareRenderer(canvas, {
      onActorTap: (actor) => {
        this.actorPopup = actor;
        this.renderOverlay();
      },
      onWalkGoal: (curPx, curPy, targetPx, targetPy, dir) => {
        this.client?.sendMove(curPx, curPy, targetPx, targetPy, dir);
      },
    });
    this.renderer.setCdnHost(this.deps.cdnHost());
    this.renderer.setLocalAid(this.selfAid);

    if (!this.client) {
      this.client = new SquareClient({
        onStatus: (status, detail) => {
          this.wsStatus = status;
          if (status === 'error' && detail) {
            this.showNotice('err', detail);
          }
          if (status === 'disconnected') {
            this.inSquare = false;
            this.pickerOpen = true;
          }
          this.renderOverlay();
        },
        onThemeList: (themes) => {
          this.themes = themes.filter((t) => t.visible);
          if (this.activeEnter) {
            const match = this.themes.find((t) => t.themeId === this.activeEnter?.themeId);
            if (match) this.activeTheme = match;
          }
          this.renderOverlay();
        },
        onEnterResult: (info) => this.handleEnterResult(info),
        onRelayRoster: (players) => this.handleRelayRoster(players),
        onPlayerAdd: (player) => this.handlePlayerAdd(player),
        onPlayerRemove: (aid) => this.handlePlayerRemove(aid),
        onPlayerMove: (aid, cx, cy, tx, ty, dir) => {
          this.renderer?.moveRemotePlayer(aid, cx, cy, tx, ty, dir);
        },
        onPlayerAction: (aid, actionType) => {
          this.renderer?.showEmote(aid, actionType);
        },
        onChat: (chat) => this.handleChat(chat),
        onWhisper: (ev) => this.handleWhisper(ev),
        onHighFiveTargets: (targets) => {
          this.highFiveTargets = new Set(targets);
          this.renderer?.setHighFiveTargets(this.highFiveTargets);
          this.renderOverlay();
        },
        onHighFiveAchieved: (ev) => this.handleHighFiveAchieved(ev),
        onPlayerList: (_count, cap, profiles) => this.handlePlayerList(cap, profiles),
        onPetRide: (aid, petId, rideState) => {
          this.renderer?.updatePetRide(aid, petId, rideState);
        },
      });
    }

    if (!this.client.isReady()) {
      this.client.connect();
    } else {
      this.client.requestThemeList();
      if (this.inSquare && this.activeEnter) {
        this.renderer.loadSquareMap(this.activeEnter.themeId, this.activeEnter.mapFile);
        this.renderer.setRoster([...this.players.values()]);
        this.renderer.setHighFiveTargets(this.highFiveTargets);
        this.renderer.setWhisperPartner(this.whisperPartnerAid);
      }
    }

    this.renderOverlay();
  }

  unmount(): void {
    this.renderer?.destroy();
    this.renderer = null;
    this.container = null;
  }

  reset(): void {
    this.unmount();
    this.client?.disconnect();
    this.client = null;
    this.wsStatus = 'disconnected';
    this.themes = [];
    this.activeTheme = null;
    this.activeEnter = null;
    this.inSquare = false;
    this.pickerOpen = true;
    this.players.clear();
    this.highFiveTargets.clear();
    this.whisperPartnerAid = '';
    this.whisperPartnerName = '';
    this.whisperPendingOutAid = '';
    this.incomingWhisper = null;
    this.chatMode = 'public';
    this.chatLog = [];
    this.actorPopup = null;
    this.rosterModalOpen = false;
  }

  private showNotice(kind: 'ok' | 'err', text: string): void {
    this.notice = { kind, text };
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.renderOverlay();
    }, 3600);
    this.renderOverlay();
  }

  private enterTheme(theme: SquareThemeInfo, squareCode?: number): void {
    this.activeTheme = theme;
    this.actorPopup = null;
    this.rosterModalOpen = false;
    this.resetWhisperLocal();
    this.client?.enterSquare(theme.themeId, squareCode);
    this.renderOverlay();
  }

  private leaveCurrentSquare(): void {
    if (this.whisperPartnerAid) {
      this.client?.sendWhisperStep(this.whisperPartnerAid, WHISPER_STEP_DISCONNECT);
    }
    this.resetWhisperLocal();
    this.client?.exitSquare();
    this.inSquare = false;
    this.activeEnter = null;
    this.players.clear();
    this.highFiveTargets.clear();
    this.actorPopup = null;
    this.rosterModalOpen = false;
    this.pickerOpen = true;
    soundEngine.setSceneBgm('square');
    this.client?.requestThemeList();
    this.renderOverlay();
  }

  private resetWhisperLocal(): void {
    this.whisperPartnerAid = '';
    this.whisperPartnerName = '';
    this.whisperPendingOutAid = '';
    this.incomingWhisper = null;
    this.chatMode = 'public';
    this.renderer?.setWhisperPartner('');
  }

  private handleEnterResult(info: SquareEnterInfo): void {
    if (info.result !== SQUARE_ENTER_OK) {
      const reason =
        info.result === SQUARE_ENTER_FULL
          ? 'That Square room is full (20/20). Try another room!'
          : info.result === SQUARE_ENTER_UNAVAILABLE
            ? 'Invalid or unavailable Square room code (use 1–9999).'
            : `Could not enter Square (code ${info.result}).`;
      this.showNotice('err', reason);
      return;
    }
    this.activeEnter = info;
    const match = this.themes.find((t) => t.themeId === info.themeId);
    if (match) this.activeTheme = match;
    this.inSquare = true;
    this.pickerOpen = false;
    this.chatLog = [];
    this.renderer?.loadSquareMap(info.themeId, info.mapFile);
    soundEngine.setSceneBgm(squareThemeBgm(info.themeId));
    soundEngine.playSfx('square_entry');
    this.renderOverlay();
  }

  private handleRelayRoster(players: SquarePlayer[]): void {
    this.players.clear();
    for (const p of players) {
      this.players.set(p.aid, p);
    }
    this.renderer?.setRoster(players);
    this.renderOverlay();
  }

  private handlePlayerAdd(player: SquarePlayer): void {
    this.players.set(player.aid, player);
    this.renderer?.upsertPlayer(player);
    this.syncPlayerCountOnly();
  }

  private handlePlayerRemove(aid: string): void {
    this.players.delete(aid);
    this.highFiveTargets.delete(aid);
    this.renderer?.removePlayer(aid);
    this.renderer?.setHighFiveTargets(this.highFiveTargets);
    if (this.whisperPartnerAid === aid || this.whisperPendingOutAid === aid) {
      this.resetWhisperLocal();
      this.showNotice('ok', 'Whisper partner left the Square.');
    }
    if (this.actorPopup?.aid === aid) {
      this.actorPopup = null;
      this.renderOverlay();
    } else {
      this.syncPlayerCountOnly();
    }
  }

  private handlePlayerList(cap: number, profiles: SquarePlayerProfile[]): void {
    if (cap > 0) this.roomCap = cap;
    for (const prof of profiles) {
      const p = this.players.get(prof.aid);
      if (p && prof.name) {
        p.name = prof.name;
      }
    }
    this.syncPlayerCountOnly();
  }

  private handleChat(chat: SquareChatEvent): void {
    const senderName =
      chat.aid === this.selfAid
        ? this.selfName
        : this.players.get(chat.aid)?.name ?? `Avatar #${chat.aid}`;
    this.renderer?.showChatBubble(chat.aid, chat.msg, false);
    if (chat.aid !== this.selfAid) {
      soundEngine.playSfx('square_chat');
    }
    this.appendChatLog({ aid: chat.aid, name: senderName, text: chat.msg, isWhisper: false });
  }

  private handleWhisper(ev: SquareWhisperEvent): void {
    if (ev.result !== 0) {
      const msg =
        ev.result === WHISPER_ERR_BUSY
          ? 'That player is already in another Whisper.'
          : ev.result === WHISPER_ERR_NOT_FOUND
            ? 'Player is no longer in this Square.'
            : ev.result === WHISPER_ERR_NOT_PAIRED
              ? 'Whisper session is not active yet.'
              : `Whisper error (${ev.result}).`;
      this.whisperPendingOutAid = '';
      this.showNotice('err', msg);
      return;
    }

    // Observer self-step update (sendAid === targetAid)
    if (ev.sendAid === ev.targetAid) {
      this.renderer?.updateWhisperStep(ev.sendAid, ev.step);
      return;
    }

    const otherAid = ev.sendAid === this.selfAid ? ev.targetAid : ev.sendAid;
    const otherName = this.players.get(otherAid)?.name ?? `Avatar #${otherAid}`;

    // Active private whisper message (step === 6 with non-empty msg)
    if (ev.step === WHISPER_STEP_CONNECT && ev.msg) {
      const senderName = ev.sendAid === this.selfAid ? this.selfName : otherName;
      this.renderer?.showChatBubble(ev.sendAid, ev.msg, true);
      if (ev.sendAid !== this.selfAid) {
        soundEngine.playSfx('square_whisper');
      }
      this.appendChatLog({ aid: ev.sendAid, name: senderName, text: ev.msg, isWhisper: true });
      return;
    }

    // Handshake steps
    if (ev.step === WHISPER_STEP_RECEIVE && ev.targetAid === this.selfAid) {
      this.incomingWhisper = { aid: ev.sendAid, name: otherName };
      soundEngine.playSfx('push');
      this.renderOverlay();
      return;
    }

    if (ev.step === WHISPER_STEP_CONNECT) {
      if (ev.sendAid === this.selfAid || ev.targetAid === this.selfAid) {
        this.incomingWhisper = null;
        this.whisperPendingOutAid = '';
        this.whisperPartnerAid = otherAid;
        this.whisperPartnerName = otherName;
        this.chatMode = 'whisper';
        this.renderer?.setWhisperPartner(otherAid);
        soundEngine.playSfx('square_whisper');
        this.showNotice('ok', `Connected to Whisper with ${otherName}!`);
      }
      return;
    }

    if (
      ev.step === WHISPER_STEP_DECLINE ||
      ev.step === WHISPER_STEP_CANCEL ||
      ev.step === WHISPER_STEP_DISCONNECT
    ) {
      if (
        this.whisperPartnerAid === otherAid ||
        this.whisperPendingOutAid === otherAid ||
        this.incomingWhisper?.aid === otherAid
      ) {
        this.resetWhisperLocal();
        this.showNotice(
          'ok',
          ev.step === WHISPER_STEP_DECLINE
            ? `${otherName} declined the Whisper.`
            : `Whisper with ${otherName} ended.`,
        );
      }
    }
  }

  private handleHighFiveAchieved(ev: SquareHighFiveEvent): void {
    if (!ev.ok) {
      this.showNotice('err', 'High-Five already claimed or unavailable.');
      return;
    }
    this.highFiveCount = ev.count;
    const otherAid = ev.myAid === this.selfAid ? ev.targetAid : ev.myAid;
    this.highFiveTargets.delete(otherAid);
    this.renderer?.setHighFiveTargets(this.highFiveTargets);
    this.renderer?.showEmote(ev.myAid, '🙌 High-Five!');
    this.renderer?.showEmote(ev.targetAid, '🙌 High-Five!');
    soundEngine.playSfx('square_hifive');
    this.deps.onBalanceChanged();
    const otherName = this.players.get(otherAid)?.name ?? `Avatar #${otherAid}`;
    this.showNotice('ok', `High-Five with ${otherName}! (${ev.count}/5 today)`);
  }

  /**
   * Append chat/whisper log entry without tearing down the chat input DOM (preserves focus!).
   */
  private appendChatLog(entry: ChatLogItem): void {
    this.chatLog.push(entry);
    if (this.chatLog.length > 24) {
      this.chatLog.shift();
    }
    const feed = this.container?.querySelector<HTMLElement>('#sq-chat-feed');
    if (feed) {
      const line = document.createElement('div');
      line.className = 'sb-sq-feed-line';
      if (entry.isWhisper) line.dataset.whisper = 'true';
      line.innerHTML = `<strong>${entry.isWhisper ? '🔒 ' : ''}${escapeHtml(entry.name)}:</strong> ${escapeHtml(entry.text)}`;
      feed.appendChild(line);
      while (feed.children.length > 4) {
        feed.removeChild(feed.firstChild!);
      }
    }
  }

  private syncPlayerCountOnly(): void {
    const pill = this.container?.querySelector<HTMLElement>('#sq-player-count');
    if (pill) {
      pill.textContent = `👥 ${this.players.size}/${this.roomCap}`;
    }
  }

  private startWhisperRequest(aid: string, name: string): void {
    this.whisperPendingOutAid = aid;
    this.actorPopup = null;
    this.client?.sendWhisperStep(this.selfAid, 1); // self step = Request
    this.client?.sendWhisperStep(aid, WHISPER_STEP_RECEIVE); // peer receives request
    this.showNotice('ok', `Sent Whisper invite to ${name}…`);
  }

  private acceptIncomingWhisper(): void {
    if (!this.incomingWhisper) return;
    const { aid, name } = this.incomingWhisper;
    this.incomingWhisper = null;
    this.whisperPartnerAid = aid;
    this.whisperPartnerName = name;
    this.chatMode = 'whisper';
    this.renderer?.setWhisperPartner(aid);
    this.client?.sendWhisperStep(this.selfAid, WHISPER_STEP_CONNECT);
    this.client?.sendWhisperStep(aid, WHISPER_STEP_CONNECT);
    soundEngine.playSfx('square_whisper');
    this.showNotice('ok', `Whispering privately with ${name}!`);
  }

  private declineIncomingWhisper(): void {
    if (!this.incomingWhisper) return;
    const { aid } = this.incomingWhisper;
    this.incomingWhisper = null;
    this.client?.sendWhisperStep(aid, WHISPER_STEP_DECLINE);
    this.renderOverlay();
  }

  private endWhisper(): void {
    const partner = this.whisperPartnerAid || this.whisperPendingOutAid;
    if (partner) {
      this.client?.sendWhisperStep(
        partner,
        this.whisperPartnerAid ? WHISPER_STEP_DISCONNECT : WHISPER_STEP_CANCEL,
      );
      this.client?.sendWhisperStep(this.selfAid, WHISPER_STEP_NONE);
    }
    this.resetWhisperLocal();
    this.renderOverlay();
  }

  private submitChat(): void {
    const text = this.chatDraft.trim();
    if (!text) return;
    this.chatDraft = '';
    const input = this.container?.querySelector<HTMLInputElement>('#sq-chat-input');
    if (input) input.value = '';

    if (this.chatMode === 'whisper' && this.whisperPartnerAid) {
      this.client?.sendWhisperChat(this.whisperPartnerAid, text);
      soundEngine.playSfx('square_whisper');
    } else {
      this.client?.sendChat(text);
      soundEngine.playSfx('square_chat');
    }
  }

  private renderOverlay(): void {
    const overlay = this.container?.querySelector<HTMLElement>('#sb-sq-overlay');
    if (!overlay) return;

    const noticeHtml = this.notice
      ? `<div class="sb-garden-toast" data-kind="${this.notice.kind}">${escapeHtml(this.notice.text)}</div>`
      : '';

    if (!this.inSquare || this.pickerOpen) {
      const cdn = this.deps.cdnHost();
      const cardsHtml =
        this.themes.length === 0
          ? `<div class="sb-sq-loading">${this.wsStatus === 'connecting' ? 'Connecting to Square directory…' : 'Loading Squares…'}</div>`
          : this.themes
              .map((t) => {
                const iconUrl = t.iconPath ? resolveAssetUrl(`/${t.iconPath.replace(/^\/+/, '')}`, cdn) : '';
                return `
                  <div class="sb-sq-card" data-theme="${t.themeId}">
                    <div class="sb-sq-card-thumb">
                      ${
                        iconUrl
                          ? `<img src="${escapeHtml(iconUrl)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />`
                          : ''
                      }
                      <span class="sb-sq-card-emoji" style="${iconUrl ? 'display:none' : 'display:flex'}">${themeEmoji(t.themeId)}</span>
                    </div>
                    <div class="sb-sq-card-info">
                      <strong>${escapeHtml(t.listName)}</strong>
                      <span class="sb-sq-card-pop">👥 ${t.userCount} online</span>
                    </div>
                    <button class="lp-btn lp-btn-green lp-btn-sm sb-sq-go-btn" data-theme="${t.themeId}" type="button">GO</button>
                  </div>
                `;
              })
              .join('');

      overlay.innerHTML = `
        <div class="sb-sq-picker-wrap">
          <section class="sb-sq-picker">
            <div class="lp-popup-head sb-sq-picker-head">
              <div>
                <h2>Squares</h2>
                <div class="lp-popup-sub">Meet up to 20 players live — chat, whisper &amp; high-five</div>
              </div>
              <div class="sb-sq-picker-head-actions">
                <button id="sq-refresh-list" class="lp-btn lp-btn-white lp-btn-sm" type="button">↻</button>
                ${
                  this.inSquare
                    ? `<button id="sq-close-picker" class="lp-btn lp-btn-white lp-btn-sm" type="button">Back</button>`
                    : ''
                }
              </div>
            </div>
            ${noticeHtml}
            <div class="sb-sq-code-row">
              <label for="sq-code-input">Code Room (optional 1–9999)</label>
              <input id="sq-code-input" class="sb-input sb-sq-code-input" type="text" inputmode="numeric" maxlength="4" placeholder="Public" value="${escapeHtml(this.codeInput)}" />
            </div>
            <div class="sb-sq-grid">
              ${cardsHtml}
            </div>
          </section>
        </div>
      `;

      overlay.querySelector('#sq-refresh-list')?.addEventListener('click', () => {
        if (!this.client?.isReady()) {
          this.client?.connect();
        } else {
          this.client.requestThemeList();
        }
      });
      overlay.querySelector('#sq-close-picker')?.addEventListener('click', () => {
        this.pickerOpen = false;
        this.renderOverlay();
      });
      const codeEl = overlay.querySelector<HTMLInputElement>('#sq-code-input');
      codeEl?.addEventListener('input', () => {
        this.codeInput = codeEl.value.replace(/\D/g, '').slice(0, 4);
        codeEl.value = this.codeInput;
      });
      overlay.querySelectorAll<HTMLButtonElement>('.sb-sq-go-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tid = Number(btn.dataset.theme);
          const theme = this.themes.find((x) => x.themeId === tid);
          if (!theme) return;
          const codeNum = this.codeInput ? Number.parseInt(this.codeInput, 10) : 0;
          this.enterTheme(theme, codeNum > 0 ? codeNum : undefined);
        });
      });
      return;
    }

    const sqName = this.activeTheme?.listName ?? `Square #${this.activeEnter?.themeId ?? ''}`;
    const roomBadge =
      this.activeEnter && this.activeEnter.squareCode > 0
        ? `Code #${this.activeEnter.squareCode}`
        : 'Public Plaza';

    const incomingHtml = this.incomingWhisper
      ? `
        <div class="sb-sq-whisper-banner">
          <span>💬 <strong>${escapeHtml(this.incomingWhisper.name)}</strong> wants to Whisper</span>
          <div class="sb-sq-whisper-banner-btns">
            <button id="sq-wh-accept" class="lp-btn lp-btn-green lp-btn-sm" type="button">Accept</button>
            <button id="sq-wh-decline" class="lp-btn lp-btn-white lp-btn-sm" type="button">Decline</button>
          </div>
        </div>
      `
      : '';

    const activeWhisperHtml = this.whisperPartnerAid
      ? `
        <div class="sb-sq-whisper-active">
          <span>🔒 Whispering with <strong>${escapeHtml(this.whisperPartnerName)}</strong></span>
          <div class="sb-sq-whisper-banner-btns">
            <button id="sq-wh-mode" class="lp-btn ${this.chatMode === 'whisper' ? 'lp-btn-coral' : 'lp-btn-white'} lp-btn-sm" type="button">
              ${this.chatMode === 'whisper' ? 'Mode: Private' : 'Mode: Public'}
            </button>
            <button id="sq-wh-end" class="lp-btn lp-btn-white lp-btn-sm" type="button">End</button>
          </div>
        </div>
      `
      : this.whisperPendingOutAid
        ? `
          <div class="sb-sq-whisper-active">
            <span>Waiting for Whisper reply…</span>
            <button id="sq-wh-end" class="lp-btn lp-btn-white lp-btn-sm" type="button">Cancel</button>
          </div>
        `
        : '';

    const recentFeedHtml = this.chatLog
      .slice(-4)
      .map(
        (m) =>
          `<div class="sb-sq-feed-line" ${m.isWhisper ? 'data-whisper="true"' : ''}><strong>${m.isWhisper ? '🔒 ' : ''}${escapeHtml(m.name)}:</strong> ${escapeHtml(m.text)}</div>`,
      )
      .join('');

    let modalHtml = '';
    if (this.actorPopup) {
      const a = this.actorPopup;
      const canHF = this.highFiveTargets.has(a.aid);
      const isWhPartner = this.whisperPartnerAid === a.aid;
      modalHtml = `
        <div class="sb-modal-backdrop" id="sq-modal-bg">
          <div class="sb-garden-modal">
            <div class="sb-modal-head-row">
              <h3>${escapeHtml(a.name)}</h3>
              <button id="sq-modal-close" class="lp-btn lp-btn-white lp-btn-sm" type="button">✕</button>
            </div>
            <p class="sb-garden-modal-sub">
              Avatar #${escapeHtml(a.aid)}${a.pet ? ` · 🐾 ${escapeHtml(a.pet.name || a.pet.code)}` : ''}
            </p>
            <div class="sb-profile-actions">
              <button id="sq-act-hifive" class="lp-btn ${canHF ? 'lp-btn-coral' : 'lp-btn-white'} lp-btn-sm" type="button" ${canHF ? '' : 'disabled'}>
                ✋ ${canHF ? 'High-Five!' : 'High-Fived'}
              </button>
              <button id="sq-act-whisper" class="lp-btn lp-btn-blue lp-btn-sm" type="button">
                💬 ${isWhPartner ? 'Whispering' : 'Whisper'}
              </button>
              <button id="sq-act-heart" class="lp-btn lp-btn-coral lp-btn-sm" type="button">♥ Heart</button>
              <button id="sq-act-garden" class="lp-btn lp-btn-green lp-btn-sm" type="button">Garden</button>
              <button id="sq-act-room" class="lp-btn lp-btn-white lp-btn-sm" type="button">Room</button>
            </div>
          </div>
        </div>
      `;
    } else if (this.rosterModalOpen) {
      const rows = [...this.players.values()]
        .map((p) => {
          const isMe = p.aid === this.selfAid;
          const canHF = !isMe && this.highFiveTargets.has(p.aid);
          return `
            <div class="sb-visit-row">
              <div>
                <strong>${escapeHtml(p.name)}</strong>
                <small>${isMe ? '(You)' : `#${escapeHtml(p.aid)}`}${canHF ? ' · ✋' : ''}</small>
              </div>
              ${
                isMe
                  ? ''
                  : `<button class="lp-btn lp-btn-blue lp-btn-sm sb-sq-pick-actor" data-aid="${escapeHtml(p.aid)}" type="button">Interact</button>`
              }
            </div>
          `;
        })
        .join('');
      modalHtml = `
        <div class="sb-modal-backdrop" id="sq-modal-bg">
          <div class="sb-garden-modal">
            <div class="sb-modal-head-row">
              <h3>Players in ${escapeHtml(sqName)} (${this.players.size}/${this.roomCap})</h3>
              <button id="sq-modal-close" class="lp-btn lp-btn-white lp-btn-sm" type="button">✕</button>
            </div>
            <div class="sb-visit-list">${rows}</div>
          </div>
        </div>
      `;
    }

    overlay.innerHTML = `
      <div class="sb-garden-bar-top">
        <div class="sb-garden-pill">
          <strong>${themeEmoji(this.activeEnter?.themeId ?? 1)} ${escapeHtml(sqName)}</strong>
          <span>${escapeHtml(roomBadge)}${this.highFiveCount > 0 ? ` · ✋ ${this.highFiveCount}/5` : ''}</span>
        </div>
        <div class="sb-garden-top-actions">
          <button id="sq-player-count" class="lp-btn lp-btn-white lp-btn-sm" type="button">👥 ${this.players.size}/${this.roomCap}</button>
          <button id="sq-btn-switch" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Squares</button>
          <button id="sq-btn-center" class="lp-btn lp-btn-white lp-btn-sm" type="button">Center</button>
          <button id="sq-btn-leave" class="lp-btn lp-btn-coral lp-btn-sm" type="button">Leave</button>
        </div>
      </div>
      <div class="sb-sq-mid">
        ${noticeHtml}
        ${incomingHtml}
      </div>
      <div class="sb-sq-bottom">
        <div id="sq-chat-feed" class="sb-sq-feed">${recentFeedHtml}</div>
        ${activeWhisperHtml}
        <div class="sb-party-bar">
          <div class="sb-party-emotes">
            <button class="lp-btn lp-btn-white lp-btn-sm sq-emote-btn" data-act="13" type="button">👋 Wave</button>
            <button class="lp-btn lp-btn-white lp-btn-sm sq-emote-btn" data-act="54" type="button">😊 Happy</button>
            <button class="lp-btn lp-btn-white lp-btn-sm sq-emote-btn" data-act="105" type="button">✨ Sparkle</button>
          </div>
          <form id="sq-chat-form" class="sb-party-composer">
            <input
              id="sq-chat-input"
              class="sb-input"
              type="text"
              maxlength="180"
              placeholder="${this.chatMode === 'whisper' && this.whisperPartnerName ? `Private whisper to ${escapeHtml(this.whisperPartnerName)}…` : `Say hi in ${escapeHtml(sqName)}…`}"
              value="${escapeHtml(this.chatDraft)}"
            />
            <button class="lp-btn ${this.chatMode === 'whisper' ? 'lp-btn-coral' : 'lp-btn-green'} lp-btn-sm" type="submit">
              ${this.chatMode === 'whisper' ? 'Whisper' : 'Send'}
            </button>
          </form>
        </div>
      </div>
      ${modalHtml}
    `;

    overlay.querySelector('#sq-player-count')?.addEventListener('click', () => {
      this.rosterModalOpen = true;
      this.actorPopup = null;
      this.client?.requestPlayerList();
      this.renderOverlay();
    });
    overlay.querySelector('#sq-btn-switch')?.addEventListener('click', () => {
      this.pickerOpen = true;
      this.client?.requestThemeList();
      this.renderOverlay();
    });
    overlay.querySelector('#sq-btn-center')?.addEventListener('click', () => {
      this.renderer?.centerOnLocal();
    });
    overlay.querySelector('#sq-btn-leave')?.addEventListener('click', () => {
      this.leaveCurrentSquare();
    });

    overlay.querySelector('#sq-wh-accept')?.addEventListener('click', () => this.acceptIncomingWhisper());
    overlay.querySelector('#sq-wh-decline')?.addEventListener('click', () => this.declineIncomingWhisper());
    overlay.querySelector('#sq-wh-mode')?.addEventListener('click', () => {
      this.chatMode = this.chatMode === 'whisper' ? 'public' : 'whisper';
      this.renderOverlay();
    });
    overlay.querySelector('#sq-wh-end')?.addEventListener('click', () => this.endWhisper());

    overlay.querySelectorAll<HTMLButtonElement>('.sq-emote-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = Number(btn.dataset.act || 13);
        this.client?.sendAction(act);
        this.renderer?.showEmote(this.selfAid, act);
      });
    });

    const chatInput = overlay.querySelector<HTMLInputElement>('#sq-chat-input');
    chatInput?.addEventListener('input', () => {
      this.chatDraft = chatInput.value;
    });
    overlay.querySelector('#sq-chat-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitChat();
    });

    // Modal handlers
    overlay.querySelector('#sq-modal-close')?.addEventListener('click', () => {
      this.actorPopup = null;
      this.rosterModalOpen = false;
      this.renderOverlay();
    });
    overlay.querySelector('#sq-modal-bg')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.actorPopup = null;
        this.rosterModalOpen = false;
        this.renderOverlay();
      }
    });

    if (this.actorPopup) {
      const target = this.actorPopup;
      overlay.querySelector('#sq-act-hifive')?.addEventListener('click', () => {
        this.client?.sendHighFive(target.aid);
        this.actorPopup = null;
        this.renderOverlay();
      });
      overlay.querySelector('#sq-act-whisper')?.addEventListener('click', () => {
        if (this.whisperPartnerAid === target.aid) {
          this.chatMode = 'whisper';
          this.actorPopup = null;
          this.renderOverlay();
        } else {
          this.startWhisperRequest(target.aid, target.name);
        }
      });
      overlay.querySelector('#sq-act-heart')?.addEventListener('click', () => {
        void sendHeart(target.aid)
          .then(() => {
            soundEngine.playSfx('heart');
            this.actorPopup = null;
            this.showNotice('ok', `Sent a ♥ Heart to ${target.name}!`);
            this.deps.onBalanceChanged();
          })
          .catch((err) => {
            this.actorPopup = null;
            this.showNotice('err', err instanceof Error ? err.message : 'Already sent a Heart today.');
          });
      });
      overlay.querySelector('#sq-act-garden')?.addEventListener('click', () => {
        this.actorPopup = null;
        this.deps.onVisitGarden(target.aid, target.name);
      });
      overlay.querySelector('#sq-act-room')?.addEventListener('click', () => {
        this.actorPopup = null;
        this.deps.onVisitRoom(target.aid, target.name);
      });
    }

    overlay.querySelectorAll<HTMLButtonElement>('.sb-sq-pick-actor').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.aid;
        if (!aid) return;
        const actor = this.renderer?.getActor(aid);
        if (actor) {
          this.rosterModalOpen = false;
          this.actorPopup = actor;
          this.renderOverlay();
        }
      });
    });
  }
}
