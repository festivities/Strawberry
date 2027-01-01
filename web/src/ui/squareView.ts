import { soundEngine } from '../audio/soundEngine';
import { sendHeart } from '../net/socialApi';
import {
  SQUARE_ENTER_FULL,
  SQUARE_ENTER_GONE,
  SQUARE_ENTER_OK,
  SQUARE_ENTER_UNAVAILABLE,
  SquareClient,
  WHISPER_ERR_NOT_FOUND,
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
import { pbFirstNumber } from '../net/proto';
import { animationUrl } from '../net/versions';
import { resolveAssetUrl } from '../net/urls';
import { BOSS_PUSH, BOSS_THEME, goToBoss } from '../net/boss';
import { NPC_EXCHANGE, NPC_FISHING_SPOT, NPC_RIDE, RIDE_RACE, type SquareAsk, type SquareNpc } from '../net/fishing';
import { enterRace, RACE_THEME } from '../net/race';
import { encodeKick, kickDegrees } from '../world/ball';
import type { IsoActor } from '../world/isoView';
import { roomReport } from '../net/safety';
import { BossRaid } from './bossRaid';
import { FishingGame } from './fishing';
import { inviteFriends } from './invite';
import { PetRace } from './race';
import { baitShop, exchangeOffice, fishBook } from './screens/fishing';
import type { Screen } from './screens/host';
import { raceScreen, rideShop } from './screens/ride';
import { ChatBar } from './chatBar';
import { showQuestComplete } from './questComplete';
import { showQuestProgress } from './questProgress';
import { NOT_MAIN_PET, NO_EMOTE_RIDING, art, ask as question, askToDismount, backButton, badge, errorText, esc, icon, keepFocus, tell } from './dom';
import { petInfo } from './petPopups';
import { transition } from './transition';
import { reportAvatar } from './report';
import { SquareRenderer } from '../world/squareRenderer';

/** Treasure Island, where raids start and end. */
const BOSS_HOME = 6;
/** LINE City, where the Riding Pet Race starts and ends. */
const RACE_HOME = 1;

export interface SquareControllerDeps {
  /** The connection fell; the shell enters again. */
  onLost: () => void;
  /** Back/Home button on phones returns to the player's own Garden. */
  onBack: () => void;
  onQuest: () => void;
  questBadge: () => boolean;
  cdnHost: () => string;
  onBalanceChanged: () => void;
  onProfile: (aid: string) => void;
  onVisitGarden: (aid: string, name?: string) => void;
  onVisitRoom: (aid: string, name?: string) => void;
  openScreen: (screen: Screen) => void;
}

interface ChatLogItem {
  aid: string;
  name: string;
  text: string;
  isWhisper: boolean;
}

/** List pictures are named by their path in the device's `files/` tree. */
function squareIconUrl(path: string, cdn: string): string {
  const rel = path.replace(/^\/+/, '');
  const ui = /^UIResource\/(.+)$/.exec(rel);
  if (ui) return `/ui_assets/${ui[1].replace(/^UIImage\//, 'UIImage_hd/')}`;
  const ani = /^animation\/(.+)$/.exec(rel);
  return resolveAssetUrl(ani ? animationUrl(ani[1]) : `/${rel}`, cdn);
}

/** The key beside GO: a private copy of one Square for everyone with the same four digits (`WorldSecretSquare.plist`). */
function askSquareCode(square: string): Promise<number> {
  const box = document.createElement('dialog');
  box.className = 'lp-popup lp-ask';
  box.innerHTML = `
    <form method="dialog" class="lp-popup-body lp-square-code">
      <h3>${esc(square)}</h3>
      <small>Meet avatars who have entered the same Square code.</small>
      <input name="code" type="text" inputmode="numeric" autocomplete="off" pattern="(?!0000)[0-9]{4}" maxlength="4" required autofocus aria-label="Enter Square Code" title="Enter the 4-digit code" />
      <div class="sb-btn-row"><button class="lp-btn lp-btn-white" type="button">CANCEL</button><button class="lp-btn lp-btn-green" type="submit">GO</button></div>
    </form>`;
  document.body.append(box);
  box.showModal();
  const input = box.querySelector('input')!;
  input.addEventListener('input', () => (input.value = input.value.replace(/\D/g, '')));
  return new Promise((resolve) => {
    let code = 0;
    box.querySelector('form')!.addEventListener('submit', () => (code = Number(input.value)));
    box.querySelector('[type="button"]')!.addEventListener('click', () => box.close());
    box.addEventListener('close', () => {
      box.remove();
      resolve(code);
    });
  });
}

export class SquareController {
  private readonly deps: SquareControllerDeps;
  private container: HTMLElement | null = null;
  private renderer: SquareRenderer | null = null;
  private client: SquareClient | null = null;

  private selfAid = '';
  private selfName = '';

  private themes: SquareThemeInfo[] = [];
  private activeTheme: SquareThemeInfo | null = null;
  private activeEnter: SquareEnterInfo | null = null;
  private inSquare = false;
  /** The Square to go back to: left for another page, or lost with the connection. */
  private returnTo: SquareEnterInfo | null = null;
  private entering = false;
  private fishing: FishingGame | null = null;
  private raid: BossRaid | null = null;
  private race: PetRace | null = null;
  /** The server lets this Square see the BOSS! sign. */
  private bossOpen = false;
  private readonly ask: SquareAsk = (m, b, r) => (this.client ? this.client.ask(m, b, r) : Promise.reject(new Error('closed')));
  private pickerOpen = true;

  private players = new Map<string, SquarePlayer>();
  private roomCap = 20;
  private readonly highFiveTargets = new Set<string>();
  private highFiveQuest = { goal: 0, gems: 0 };

  // Private 1:1 Whisper state
  private whisperPartnerAid = '';
  private whisperPartnerName = '';
  private whisperPendingOutAid = '';
  private incomingWhisper: { aid: string; name: string } | null = null;
  private chatMode: 'public' | 'whisper' = 'public';
  private chat: ChatBar | null = null;
  private chatLog: ChatLogItem[] = [];

  private rosterModalOpen = false;
  private actorPopup: IsoActor | null = null;
  private notice: { kind: 'ok' | 'err'; text: string } | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: SquareControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string, selfName: string): void {
    this.renderer?.destroy();
    this.renderer = null;
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || 'Avatar';

    this.container.innerHTML = `
      <div class="sb-sq-root">
        <canvas id="sb-sq-canvas" class="sb-sq-canvas"></canvas>
        <div id="sb-sq-overlay" class="sb-sq-overlay"></div>
        <div id="sb-sq-fishing" class="lp-fishing"></div>
      </div>
    `;
    this.chat = new ChatBar({
      max: 180,
      cdn: this.deps.cdnHost(),
      send: (text) => this.submitChat(text),
      emote: (action) => {
        if (this.renderer?.riding) return void tell(NO_EMOTE_RIDING);
        this.client?.sendAction(action);
        this.renderer?.playAction(this.selfAid, action);
      },
      members: () => this.openRoster(),
    });
    this.container.firstElementChild!.append(this.chat.root);

    const canvas = this.container.querySelector('#sb-sq-canvas') as HTMLCanvasElement;
    this.renderer = new SquareRenderer(canvas, {
      onMusic: (map, ogg) => this.inSquare && soundEngine.setMapBgm(map, ogg),
      onActorTap: (actor) => {
        this.actorPopup = actor;
        this.renderOverlay();
      },
      onWalk: (curPx, curPy, targetPx, targetPy, dir) => {
        this.client?.sendMove(curPx, curPy, targetPx, targetPy, dir);
      },
      onAction: (action, dir) => {
        if (this.inSquare) this.client?.sendAction(action, dir);
      },
      onGem: () => this.openList(),
      onNpc: (npc) => {
        if (npc.kind === NPC_FISHING_SPOT) this.startFishing(npc);
        else if (npc.kind === NPC_EXCHANGE) this.deps.openScreen(exchangeOffice(this.ask));
        else if (npc.kind === NPC_RIDE) this.deps.openScreen(npc.event === RIDE_RACE ? raceScreen(this.ask, (w) => this.toRace(w)) : rideShop(this.ask));
        else this.deps.openScreen(baitShop(this.ask));
      },
      onHighFive: (aid) => this.client?.sendHighFive(aid),
      onKick: (ball, at, dir) => this.client?.sendData(31, encodeKick(ball, at, kickDegrees(dir))),
      onRide: (petId, on) => this.client?.sendPetRide(petId, on),
      onPetTap: (petId) => void petInfo(petId, { cdn: this.deps.cdnHost(), own: false }),
      onRideBlocked: (petId) => void askToDismount().then((yes) => yes && this.client?.sendPetRide(petId, false)),
    });
    this.renderer.setCdnHost(this.deps.cdnHost());
    this.renderer.setLocalAid(this.selfAid);
    this.renderer.highFives = this.highFiveTargets;

    if (!this.client) {
      this.client = new SquareClient({
        onStatus: (status, detail) => {
          if (status === 'error') this.entering = false;
          if (status === 'error' && detail) {
            this.showNotice('err', detail);
          }
          if (status === 'disconnected') {
            void this.fishing?.leave(true);
            this.fishing = null;
            delete this.container?.dataset.fishing;
            void this.raid?.leave(true);
            this.raid = null;
            this.race?.leave(true);
            this.race = null;
            if (this.inSquare) this.returnTo = this.activeEnter;
            this.entering = this.returnTo !== null;
            this.inSquare = false;
            if (this.container) this.deps.onLost();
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
        onPlayerMove: (aid, _cx, _cy, tx, ty) => {
          this.renderer?.moveRemotePlayer(aid, tx, ty);
        },
        onPlayerAction: (aid, actionType) => {
          this.renderer?.playAction(aid, actionType);
        },
        onChat: (chat) => this.handleChat(chat),
        onWhisper: (ev) => this.handleWhisper(ev),
        onHighFiveTargets: (targets) => {
          for (const aid of targets) this.highFiveTargets.add(aid); // a newcomer comes in a list of one
          this.renderOverlay();
        },
        onHighFiveQuest: (goal, gems) => {
          this.highFiveQuest = { goal, gems };
        },
        onHighFiveAchieved: (ev) => this.handleHighFiveAchieved(ev),
        onPlayerList: (_count, cap, profiles) => this.handlePlayerList(cap, profiles),
        onFisher: (aid, fishing) => this.renderer?.setBusy(aid, fishing),
        onBoss: (msgid, body) => {
          if (msgid !== BOSS_PUSH.icon) return this.raid?.push(msgid, body);
          this.bossOpen = pbFirstNumber(body, 1) > 0;
          this.renderOverlay();
        },
        onRace: (msgid, body) => this.race?.push(msgid, body),
        onKick: (kick) => this.renderer?.kickBall(kick),
        onPlaced: (serial, px, py) => this.renderer?.placeBall(serial, { px, py }),
        onPetRide: (ok, aid, petId, rideState) => {
          if (ok) this.renderer?.updatePetRide(aid, petId, rideState);
          else if (aid === this.selfAid) void tell(NOT_MAIN_PET);
        },
        onNpcUpdate: (npcs) => this.renderer?.updateNpcs(npcs),
        onBeginEvent: (ev) => this.renderer?.beginEvent(ev.eventType, ev.soundName),
        onEndEvent: (ev) => this.renderer?.endEvent(ev.eventType),
      });
    }

    if (!this.client.isReady()) {
      this.client.connect();
    } else {
      this.client.requestThemeList();
      if (this.inSquare && this.activeEnter) {
        this.renderer.loadSquareMap(this.activeEnter.themeId, this.activeEnter.mapFile);
        this.renderer.setNpcs(this.activeEnter.npcs);
        this.renderer.setRoster([...this.players.values()]);
        this.renderer.setWhisperPartner(this.whisperPartnerAid);
      }
    }
    const back = this.returnTo;
    this.returnTo = null;
    if (back) {
      this.entering = true;
      this.client.enterSquare(back.themeId, back.squareCode || undefined, true);
    }

    this.renderOverlay();
  }

  unmount(): void {
    if (this.inSquare) {
      // Leaving Square intentionally exits the room and clears return state so MENU / Warp Stone always open the list
      // [S] `NaGardenInNpcSummonStone::DoInteriorInteraction` 0x1edc080 -> `SceneChangeDirectByType(18)` 0x1ceb5a0.
      if (this.whisperPartnerAid) this.client?.sendWhisperStep(this.whisperPartnerAid, WHISPER_STEP_DISCONNECT);
      this.resetWhisperLocal();
      this.client?.exitSquare();
    }
    this.returnTo = null;
    this.entering = false;
    this.inSquare = false;
    this.activeEnter = null;
    this.activeTheme = null;
    this.pickerOpen = true;
    this.players.clear();
    this.highFiveTargets.clear();
    this.actorPopup = null;
    this.rosterModalOpen = false;
    void this.raid?.leave(true);
    this.raid = null;
    this.race?.leave(true);
    this.race = null;
    void this.fishing?.leave();
    this.fishing = null;
    this.renderer?.destroy();
    this.renderer = null;
    this.container = null;
  }

  /** Shows the list of Squares (`NaWorldEnterThemeLayer`), refreshing counts from Cherry. */
  openList(): void {
    this.pickerOpen = true;
    this.actorPopup = null;
    this.rosterModalOpen = false;
    this.client?.requestThemeList();
    this.renderOverlay();
  }

  reset(): void {
    this.unmount();
    this.client?.disconnect();
    this.client = null;
    this.returnTo = null;
    this.entering = false;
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
    const change = () => {
      this.entering = true;
      this.client?.enterSquare(theme.themeId, squareCode);
      this.renderOverlay();
    };
    transition.run('square', change, () => this.ready);
  }

  /** Whether the page has a Square to go back into. */
  get returning(): boolean {
    return this.returnTo !== null;
  }

  /** Whether the scene can be shown: inside with everything loaded, or not coming. */
  get ready(): boolean {
    return !this.entering && (!this.inSquare || (this.renderer?.settled ?? true));
  }

  private startFishing(npc: SquareNpc): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-sq-fishing');
    if (!host || !this.renderer || this.fishing) return;
    this.actorPopup = null;
    this.container!.dataset.fishing = 'true';
    this.fishing = new FishingGame(host, npc, {
      ask: this.ask,
      scene: this.renderer,
      aid: this.selfAid,
      cdnHost: this.deps.cdnHost(),
      onGems: () => this.deps.onBalanceChanged(),
      onLeave: () => {
        this.fishing = null;
        delete this.container?.dataset.fishing;
      },
    });
  }

  /** Follows an invitation that came as a push. The Square page must be open. */
  acceptInvite(aid: string): void {
    this.client?.acceptInvite(aid);
  }

  /** In a raid or a race no invitation may interrupt. */
  get raiding(): boolean {
    return this.raid !== null || this.race !== null;
  }

  private toRace(world: Uint8Array): void {
    this.client?.sendData(94, enterRace(world));
  }

  private openRace(info: SquareEnterInfo): void {
    if (this.race) return this.race.enter(info); // a rematch
    const me = this.players.get(this.selfAid);
    if (!me) return;
    this.actorPopup = null;
    this.race = new PetRace(
      {
        ask: this.ask,
        send: (msgid, body) => this.client?.sendData(msgid, body),
        me,
        cdnHost: this.deps.cdnHost(),
        move: (world) => this.toRace(world),
        onMoney: () => this.deps.onBalanceChanged(),
        onLeave: () => {
          this.race = null;
          this.client?.enterSquare(RACE_HOME, this.activeEnter?.squareCode || undefined);
        },
      },
      info,
    );
  }

  private invite(): Promise<void> {
    return inviteFriends(
      'Square invite',
      this.activeTheme?.listName ?? 'Square',
      new Set(this.players.keys()),
      (aid) => this.client?.invite(aid) ?? false,
      () => !this.inSquare,
    );
  }

  /** The BOSS! GO sign [S] `NaWorldFishing::SetBossRoomGuestInfo` 0x1dc9b6c. */
  private async callBoss(refill = false): Promise<void> {
    try {
      const go = await goToBoss(this.ask, refill);
      if (refill) this.deps.onBalanceChanged();
      if (go.ok) {
        // A refill only fills the tries up; without one the server's enter reply opens the raid.
        if (refill) await tell(`Available numbers of Boss Raids have filled up!\n (Available Boss Raids: ${go.left}/${go.max})`);
        return;
      }
      if (refill) await tell('Not enough gems.');
      else if (!go.gems) await tell('Exceeded the maximum \nnumber of Boss Raids.');
      else if (
        await question(
          `You’ve already used up your maximum number of Boss Raids.\n Recharge the maximum numbers?\n(Available Boss Raids: ${go.left}/${go.max})`,
          `${go.gems.toLocaleString()} Gems`,
        )
      )
        await this.callBoss(true);
    } catch (err) {
      this.showNotice('err', errorText(err));
    }
  }

  private openRaid(): void {
    void this.raid?.leave(true);
    void this.fishing?.leave();
    this.actorPopup = null;
    this.raid = new BossRaid({
      ask: this.ask,
      send: (msgid, body) => this.client?.sendData(msgid, body),
      aid: this.selfAid,
      cdnHost: this.deps.cdnHost(),
      onMoney: () => this.deps.onBalanceChanged(),
      onLeave: () => {
        this.raid = null;
        this.client?.enterSquare(BOSS_HOME, this.activeEnter?.squareCode);
      },
    });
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
    this.renderer?.clearWorld();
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
    this.entering = false;
    if (info.result !== SQUARE_ENTER_OK) {
      const reason =
        info.result === SQUARE_ENTER_FULL
          ? 'Now all rooms are full, please wait and try again.'
          : info.result === SQUARE_ENTER_GONE
            ? "The avatar who invited you isn't in the square."
            : info.result === SQUARE_ENTER_UNAVAILABLE
            ? 'Invalid information entered. Please try again.'
            : 'An error has occurred. Please try again.';
      this.showNotice('err', reason);
      return;
    }
    if (info.themeId === BOSS_THEME) return this.openRaid();
    if (info.themeId === RACE_THEME) return this.openRace(info);
    this.activeEnter = info;
    this.bossOpen = false;
    const match = this.themes.find((t) => t.themeId === info.themeId);
    if (match) this.activeTheme = match;
    this.inSquare = true;
    this.pickerOpen = false;
    this.chatLog = [];
    this.renderer?.clearWorld();
    this.renderer?.loadSquareMap(info.themeId, info.mapFile);
    this.renderer?.setNpcs(info.npcs);
    soundEngine.playSfx('square_entry');
    this.renderOverlay();
  }

  private handleRelayRoster(players: SquarePlayer[]): void {
    this.players.clear();
    for (const p of players) {
      this.players.set(p.aid, p);
    }
    this.renderer?.setRoster(players);
    // The list of poles stays empty; asking for it makes the server send the BOSS! sign.
    if (this.activeEnter?.themeId === BOSS_HOME) this.ask(59, new Uint8Array(0), 78).catch(() => undefined);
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
    if (this.whisperPartnerAid === aid || this.whisperPendingOutAid === aid) {
      this.showNotice('ok', `${this.whisperPartnerName || 'Avatar'} left the Square.`);
      this.resetWhisperLocal();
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
        : this.players.get(chat.aid)?.name ?? 'Avatar';
    this.renderer?.say(chat.aid, chat.msg, false);
    if (chat.aid !== this.selfAid) {
      soundEngine.playSfx('square_chat');
    }
    this.appendChatLog({ aid: chat.aid, name: senderName, text: chat.msg, isWhisper: false });
  }

  private handleWhisper(ev: SquareWhisperEvent): void {
    if (ev.result !== 0) {
      const peer = this.players.get(this.whisperPartnerAid || this.whisperPendingOutAid)?.name ?? 'Avatar';
      const msg =
        ev.result === WHISPER_ERR_NOT_FOUND ? `${peer} left the Square.` : `Whisper with ${peer} failed.`;
      this.whisperPendingOutAid = '';
      this.showNotice('err', msg);
      return;
    }

    // Observer self-step update (sendAid === targetAid)
    if (ev.sendAid === ev.targetAid) {
      return;
    }

    const otherAid = ev.sendAid === this.selfAid ? ev.targetAid : ev.sendAid;
    const otherName = this.players.get(otherAid)?.name ?? 'Avatar';

    // Active private whisper message (step === 6 with non-empty msg)
    if (ev.step === WHISPER_STEP_CONNECT && ev.msg) {
      const senderName = ev.sendAid === this.selfAid ? this.selfName : otherName;
      this.renderer?.say(ev.sendAid, ev.msg, true);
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
        this.showNotice('ok', "You're doing it! You're whispering!");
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
            ? `Whisper with ${otherName} failed.`
            : 'Whisper finished.',
        );
      }
    }
  }

  private handleHighFiveAchieved(ev: SquareHighFiveEvent): void {
    this.renderer?.highFived(ev.myAid, ev.targetAid, ev.ok);
    if (!ev.ok) {
      this.showNotice('err', 'An error has occurred. Please try again.');
      return;
    }
    if (ev.myAid !== this.selfAid) return; // the count is the other one's
    this.highFiveTargets.delete(ev.targetAid);
    const { goal, gems } = this.highFiveQuest;
    if (ev.count < goal && this.container) showQuestProgress(this.container, 'myroom_popup_deco_quest_item_05.png', 'High Five in the \nSquare.', ev.count, goal);
    if (goal && ev.count >= goal) {
      this.highFiveTargets.clear();
      this.deps.onBalanceChanged();
      showQuestComplete('High five\nQUEST COMPLETE', gems, this.deps.cdnHost());
    }
    this.renderOverlay();
  }

  /**
   * Append chat/whisper log entry without tearing down the chat input DOM (preserves focus!).
   */
  private appendChatLog(entry: ChatLogItem): void {
    this.chatLog.push(entry);
    if (this.chatLog.length > 60) {
      this.chatLog.shift();
    }
    this.chat?.lines(this.chatLog);
  }

  private openRoster(): void {
    this.rosterModalOpen = true;
    this.actorPopup = null;
    this.client?.requestPlayerList();
    this.renderOverlay();
  }

  updateBadges(): void {
    const dot = this.container?.querySelector<HTMLElement>('#sq-phone-quest [data-dot="quest"]');
    if (dot) dot.hidden = !this.deps.questBadge();
  }

  private syncPlayerCountOnly(): void {
    const text = `${this.players.size}/${this.roomCap}`;
    const el = this.container?.querySelector<HTMLElement>('#sq-player-count span');
    if (el) el.textContent = text;
  }

  private startWhisperRequest(aid: string): void {
    this.whisperPendingOutAid = aid;
    this.actorPopup = null;
    this.client?.sendWhisperStep(this.selfAid, 1); // self step = Request
    this.client?.sendWhisperStep(aid, WHISPER_STEP_RECEIVE); // peer receives request
    this.showNotice('ok', 'Request a whisper and whisp away.');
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
    this.showNotice('ok', "You're doing it! You're whispering!");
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

  private submitChat(text: string): void {
    if (this.chatMode === 'whisper' && this.whisperPartnerAid) {
      this.client?.sendWhisperChat(this.whisperPartnerAid, text);
      soundEngine.playSfx('square_whisper');
    } else {
      this.client?.sendChat(text);
      soundEngine.playSfx('square_chat');
    }
  }

  /** Heads of the players, drawn from what they wear. */
  private paintFaces(overlay: HTMLElement): void {
    const list = this.rosterModalOpen && !this.actorPopup ? [...this.players.keys()] : this.actorPopup ? [this.actorPopup.aid] : [];
    overlay.querySelectorAll<HTMLCanvasElement>('.lp-roster canvas, .lp-mini-face canvas').forEach((c, i) => {
      this.renderer?.drawFace(list[i], c);
    });
  }

  private renderOverlay(): void {
    const overlay = this.container?.querySelector<HTMLElement>('#sb-sq-overlay');
    if (overlay) keepFocus(overlay, () => this.drawOverlay(overlay));
    if (this.chat) {
      this.chat.root.hidden =
        !this.inSquare ||
        this.pickerOpen ||
        this.rosterModalOpen ||
        Boolean(this.actorPopup) ||
        Boolean(this.fishing) ||
        Boolean(this.raid) ||
        Boolean(this.race);
    }
  }

  private drawOverlay(overlay: HTMLElement): void {
    if (this.entering && !this.inSquare) {
      overlay.innerHTML = '<div class="sb-sq-loading">Connecting to the server...<br />Please wait.</div>';
      return;
    }

    const noticeHtml = this.notice
      ? `<div class="sb-garden-toast" data-kind="${this.notice.kind}">${esc(this.notice.text)}</div>`
      : '';

    if (!this.inSquare || this.pickerOpen) {
      const cdn = this.deps.cdnHost();
      const cardsHtml =
        this.themes.length === 0
          ? `<div class="sb-sq-loading">Connecting to the server...<br />Please wait.</div>`
          : this.themes
              .map((t) => {
                const thumb = t.iconPath ? art(squareIconUrl(t.iconPath, cdn)) : '';
                return `
                  <div class="lp-cell">
                    <button class="sb-sq-name" data-theme="${t.themeId}" type="button"><span class="lp-cell-thumb">${art('/ui_assets/UIImage_hd/world_deco_theme_img_default.png')}${thumb}</span>
                    <span class="lp-cell-main">
                      <strong>${esc(t.listName)}</strong>
                      <small>${art('/ui_assets/UIImage_hd/world_deco_avatar.png')}${t.userCount.toLocaleString()}</small>
                    </span>
                    </button>
                    <button class="sb-sq-key" data-key="${t.themeId}" type="button" aria-label="Enter Square Code: ${esc(t.listName)}"></button>
                    <button class="lp-go" data-theme="${t.themeId}" type="button" tabindex="-1" aria-hidden="true">GO</button>
                  </div>
                `;
              })
              .join('');

      overlay.innerHTML = `
        <div class="sb-sq-picker-wrap">
          <section class="lp-sheet lp-sq-list" aria-label="Square">
            <header class="lp-sheet-head">
              <button id="sq-go-home" class="lp-head-btn" type="button" aria-label="Home">${art('/ui_assets/UIImage_hd/common_top_home_01.png')}</button>
              <h2>SQUARE</h2>
              <button id="sq-close-picker" class="lp-head-btn lp-head-right" type="button" aria-label="Close">${art('/ui_assets/UIImage_hd/common_top_close_x_01.png')}</button>
            </header>
            ${noticeHtml}
            <div class="sb-sq-grid">
              ${cardsHtml}
            </div>
          </section>
        </div>
      `;

      overlay.querySelector('#sq-go-home')?.addEventListener('click', () => {
        this.deps.onBack();
      });
      const closePicker = () => {
        if (!this.inSquare) return this.deps.onBack();
        this.pickerOpen = false;
        this.renderOverlay();
      };
      overlay.querySelector('#sq-close-picker')?.addEventListener('click', closePicker);
      const themeOf = (id?: string) => this.themes.find((x) => String(x.themeId) === id);
      overlay.querySelectorAll<HTMLButtonElement>('[data-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const theme = themeOf(btn.dataset.theme);
          if (theme) this.enterTheme(theme);
        });
      });
      overlay.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const theme = themeOf(btn.dataset.key);
          const code = theme && (await askSquareCode(theme.listName));
          if (code) this.enterTheme(theme, code);
        });
      });
      return;
    }

    const sqName = this.activeTheme?.listName ?? 'Square';
    const roomBadge =
      this.activeEnter && this.activeEnter.squareCode > 0
        ? `Code ${this.activeEnter.squareCode}`
        : '';

    const incomingHtml = this.incomingWhisper
      ? `
        <div class="sb-sq-whisper-banner">
          <span><strong>${esc(this.incomingWhisper.name)}</strong> asked you to Whisper.</span>
          <div class="sb-sq-whisper-banner-btns">
            <button id="sq-wh-accept" class="lp-btn lp-btn-green lp-btn-sm" type="button">ACCEPT</button>
            <button id="sq-wh-decline" class="lp-btn lp-btn-white lp-btn-sm" type="button">Decline</button>
          </div>
        </div>
      `
      : '';

    const activeWhisperHtml = this.whisperPartnerAid
      ? `
        <div class="sb-sq-whisper-active">
          <span>WHISPER <strong>${esc(this.whisperPartnerName)}</strong></span>
          <div class="sb-sq-whisper-banner-btns">
            <button id="sq-wh-mode" class="lp-btn ${this.chatMode === 'whisper' ? 'lp-btn-coral' : 'lp-btn-white'} lp-btn-sm" type="button">
              ${this.chatMode === 'whisper' ? 'WHISPER' : 'All'}
            </button>
            <button id="sq-wh-end" class="lp-btn lp-btn-white lp-btn-sm" type="button">Leave</button>
          </div>
        </div>
      `
      : this.whisperPendingOutAid
        ? `
          <div class="sb-sq-whisper-active">
            <span>Waiting</span>
            <button id="sq-wh-end" class="lp-btn lp-btn-white lp-btn-sm" type="button">Cancel</button>
          </div>
        `
        : '';

    let modalHtml = '';
    if (this.actorPopup) {
      const a = this.actorPopup;
      const canHF = this.highFiveTargets.has(a.aid);
      const pet = this.renderer?.petOf(a.aid);
      modalHtml = `
        <div class="sb-modal-backdrop" id="sq-modal-bg">
          <div class="lp-mini-card" role="dialog" aria-label="${esc(a.name)}">
            <div class="lp-mini-top">
              <button id="sq-modal-close" type="button" aria-label="Close">${art('/ui_assets/UIImage_hd/profile_mini_popup_x_2.png')}</button>
              <strong>${badge(a.badge)}${esc(a.name)}</strong>
              <button id="sq-act-profile" class="lp-mini-face" type="button" aria-label="Profile"><canvas width="132" height="132"></canvas></button>
              <button id="sq-act-heart" class="lp-mini-heart" type="button" aria-label="Give Hearts">${art('/ui_assets/UIImage_hd/profile_popup_ico_heart.png')}</button>
              ${pet ? `<small>${esc(pet.name)}</small>` : ''}
            </div>
            <button id="sq-act-hifive" type="button" ${canHF ? '' : 'disabled'}>High Five</button>
            <button id="sq-act-whisper" type="button">WHISPER</button>
            <button id="sq-act-garden" type="button">Garden</button>
            <button id="sq-act-room" type="button">Room</button>
            <button id="sq-act-report" class="lp-mini-red" type="button">Report</button>
          </div>
        </div>
      `;
    } else if (this.rosterModalOpen) {
      const cells = [...this.players.values()]
        .map((p) => `<button class="sb-sq-pick-actor" data-aid="${esc(p.aid)}" type="button" ${p.aid === this.selfAid ? 'disabled' : ''}><canvas width="150" height="150"></canvas><span>${badge(p.badgeIcon)}${esc(p.name)}</span></button>`)
        .join('');
      modalHtml = `
        <section class="lp-roster" aria-label="Members">
          <header><h2>${art('/ui_assets/UIImage_hd/world_deco_friends_list_title_icon.png')}${esc(sqName)} <small>(${this.players.size}/${this.roomCap})</small></h2><button id="sq-modal-close" type="button" aria-label="Close">${art('/ui_assets/UIImage_hd/btn_close01.png')}</button></header>
          <div class="lp-roster-grid" data-keep="roster">${cells}<button id="sq-invite" type="button">${art('/ui_assets/UIImage_hd/friends_btn_avatar_invite.png')}<span>INVITE</span></button></div>
        </section>
      `;
    }

    const hasFishing = Boolean(this.activeEnter?.npcs.some((n) => n.kind === NPC_FISHING_SPOT));
    const questDot = this.deps.questBadge();
    overlay.innerHTML = `
      <div class="sb-garden-bar-top lp-desk-only">
        <div class="lp-title">
          <strong>${esc(sqName)}</strong>
          ${roomBadge ? `<span>${esc(roomBadge)}</span>` : ''}
        </div>
        <div class="sb-garden-top-actions">
          <button id="sq-player-count" class="lp-top" type="button" aria-label="Members">${icon('home_380_icon_friends')}<span>${this.players.size}/${this.roomCap}</span></button>
          ${hasFishing ? `<button id="sq-btn-book" class="lp-top" type="button">${art('/ui_assets/UIImage_hd/btn_yellow_fishingshop.png', 'lp-coin')}Fish</button>` : ''}
          <button id="sq-btn-switch" class="lp-top" type="button">${icon('home_380_playsub_btn_square')}Square</button>
          <button id="sq-btn-leave" class="lp-top" type="button">${icon('room_party_end_icon')}Leave</button>
        </div>
      </div>
      <div class="lp-world-top lp-phone-only">
        ${backButton('sq-phone-back', 'Square')}
        ${this.bossOpen ? `<button id="sq-phone-boss" class="lp-world-boss" type="button" aria-label="Boss Raid">${art('/ui_assets/UIImage_hd/homenew_topmenu_square_boss_2.png')}</button>` : ''}
        ${hasFishing ? `<button id="sq-phone-collect" class="lp-world-collect" type="button" aria-label="Fish Book">${art('/ui_assets/UIImage_hd/homenew_topmenu_square_collect.png')}</button>` : ''}
        <button id="sq-phone-quest" class="lp-world-quest" type="button" aria-label="Quest">${art('/ui_assets/UIImage_hd/homenew_topmenu_square_quest.png')}<i class="lp-notidot" data-dot="quest" ${questDot ? '' : 'hidden'}></i></button>
      </div>
      <div class="sb-sq-mid">
        ${this.bossOpen ? `<button id="sq-btn-boss" class="lp-boss-sign lp-desk-only" type="button" aria-label="Boss Raid">${art('/ui_assets/UIImage_hd/homenew_topmenu_square_boss_2.png')}</button>` : ''}
        ${noticeHtml}
        ${incomingHtml}
      </div>
      <div class="sb-sq-bottom">
        ${activeWhisperHtml}
      </div>
      ${modalHtml}
    `;

    const openPicker = () => this.openList();
    overlay.querySelector('#sq-player-count')?.addEventListener('click', () => this.openRoster());
    overlay.querySelector('#sq-btn-boss')?.addEventListener('click', () => void this.callBoss());
    overlay.querySelector('#sq-phone-boss')?.addEventListener('click', () => void this.callBoss());
    overlay.querySelector('#sq-btn-book')?.addEventListener('click', () => this.deps.openScreen(fishBook(this.ask)));
    overlay.querySelector('#sq-phone-collect')?.addEventListener('click', () => this.deps.openScreen(fishBook(this.ask)));
    overlay.querySelector('#sq-phone-quest')?.addEventListener('click', () => this.deps.onQuest());
    overlay.querySelector('#sq-btn-switch')?.addEventListener('click', openPicker);
    overlay.querySelector('#sq-phone-back')?.addEventListener('click', openPicker);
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

    this.chat?.whisperTo(this.chatMode === 'whisper' ? this.whisperPartnerName : '');
    this.paintFaces(overlay);

    // Modal handlers
    overlay.querySelector('#sq-invite')?.addEventListener('click', () => void this.invite().catch((err) => this.showNotice('err', errorText(err))));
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
      overlay.querySelector('#sq-act-profile')?.addEventListener('click', () => this.deps.onProfile(target.aid));
      overlay.querySelector('#sq-act-report')?.addEventListener('click', () => {
        this.actorPopup = null;
        this.renderOverlay();
        void reportAvatar(target.aid, target.name, (c) => this.client?.sendData(12, roomReport(target.aid, target.name, c)));
      });
      overlay.querySelector('#sq-act-hifive')?.addEventListener('click', () => {
        this.renderer?.highFive(target.aid);
        this.actorPopup = null;
        this.renderOverlay();
      });
      overlay.querySelector('#sq-act-whisper')?.addEventListener('click', () => {
        if (this.whisperPartnerAid === target.aid) {
          this.chatMode = 'whisper';
          this.actorPopup = null;
          this.renderOverlay();
        } else {
          this.startWhisperRequest(target.aid);
        }
      });
      overlay.querySelector('#sq-act-heart')?.addEventListener('click', () => {
        void sendHeart(target.aid)
          .then(() => {
            soundEngine.playSfx('heart');
            this.actorPopup = null;
            this.showNotice('ok', `You gave ${target.name} a Heart.`);
            this.deps.onBalanceChanged();
          })
          .catch((err) => {
            this.actorPopup = null;
            this.showNotice('err', errorText(err, 'Already gave a heart to this avatar.'));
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
