import { soundEngine } from '../audio/soundEngine';
import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
import { fetchAvatarInfo } from '../net/avatarApi';
import { gardenButtons } from '../net/gameApi';
import {
  BUTLER_AID,
  FOOTPRINT_ALREADY_LEFT,
  GardenGatewayClient,
  NPC_FOOTPRINTS,
  type FootprintPadState,
  type FootprintRow,
  type GardenNpc,
  type GardenRemotePlayer,
  type GatherRewardEvent,
  type GatherStatusInfo,
} from '../net/gardenWs';
import { itemAssetBasePath } from '../avatar/itemcode';
import { api } from '../net/gameApi';
import { fetchProfile, resolveProfilePhotoUrl, sendHeart, type BadgeInfos } from '../net/socialApi';
import { resolveAssetUrl } from '../net/urls';
import { art, backButton, errorText, esc, icon, keepFocus } from './dom';
import { transition } from './transition';
import { GardenRenderer, classifyGardenNpc, type GardenNpcKind, type GardenNpcLabel } from '../world/gardenRenderer';

/** Garden parts that open a screen of the MENU. */
const LINKS: Partial<Record<GardenNpcKind, string>> = {
  circle: 'goSomewhere(circle)',
  workshop: 'goSomewhere(factory)',
  events: 'goSomewhere(subMoreEvent)',
};

export interface GardenControllerDeps {
  /** The connection fell; the shell enters again. */
  onLost: () => void;
  onLink: (linkType: string, detail: string) => void;
  cdnHost: () => string;
  onBalanceChanged: () => void;
  onNavigateTab: (tab: 'room' | 'square' | 'dm') => void;
  /** Into the house: the room of the Garden's owner. */
  onRoom: (aid: string) => void;
  onProfile: (aid: string) => void;
  onMailbox: () => void;
  onButler: () => void;
  onNews: () => void;
  onQuest: () => void;
  onMenu: () => void;
  onNeighborCall: () => void;
  badges: () => BadgeInfos;
  questBadge: () => boolean;
}

interface ActiveGatherGame {
  npc: GardenNpc;
  label: GardenNpcLabel;
  requiredTaps: number;
  taps: number;
  busy: boolean;
}

function formatElapsed(sec: number): string {
  const days = Math.floor(sec / 86400);
  return days < 1 ? 'Today' : days === 1 ? '1 day ago' : `${days} days ago`;
}

function footprintWait(resetUnix: number): string {
  const min = Math.ceil((resetUnix - Date.now() / 1000) / 60);
  return min > 0
    ? `You can leave Footprints after ${Math.floor(min / 60)} hour(s) and ${min % 60} minute(s).`
    : 'You can leave Footprints very soon!';
}

function toAppearance(
  gender: string,
  skin: string,
  items: Array<{ itemCode: string; colorAndTransparencies?: Array<{ colorCode: string; transparency: number }> }>,
): AvatarAppearance {
  return {
    animal: gender === 'ANIMAL' || gender === 'A',
    skin: skinNumber(skin),
    items: items.map((i) => ({ code: i.itemCode, dyes: i.colorAndTransparencies })),
  };
}

export class GardenController {
  private readonly deps: GardenControllerDeps;
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private renderer: GardenRenderer | null = null;
  private client: GardenGatewayClient | null = null;

  private selfAid = '';
  private selfName = '';
  private selfAppearance: AvatarAppearance = { animal: false, skin: 0, items: [] };

  private ownerAid = '';
  private ownerName = '';
  private mapStem = '';
  private wsStatus: 'disconnected' | 'connecting' | 'ready' | 'error' = 'disconnected';
  private npcs: GardenNpc[] = [];
  private remotePlayers: GardenRemotePlayer[] = [];
  private butler: GardenRemotePlayer | null = null;
  private gatherInfos: GatherStatusInfo[] = [];
  private footprintPad: FootprintPadState = { viewIcon: false, newCount: 0, resetUnix: 0 };

  private notice: { kind: 'ok' | 'err'; text: string } | null = null;
  private gatherGame: ActiveGatherGame | null = null;
  private rewardPopup: GatherRewardEvent | null = null;
  /** A gathering game runs in the scene, and its avatar has rejoiced. */
  private gathering = false;
  private celebrated = false;
  /** The server has let us into the Garden asked for last, or refused. */
  private arrived = false;
  private visit = 0;
  private footprintModalRows: FootprintRow[] | null = null;
  private visitorPhotos = new Map<string, string>();

  constructor(deps: GardenControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string, selfName: string, targetOwnerAid?: string, targetOwnerName?: string): void {
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || 'Avatar';
    const desiredOwner = targetOwnerAid || this.ownerAid || selfAid;
    this.arrived = false;
    this.ownerName = targetOwnerName || (desiredOwner === selfAid ? this.selfName : 'Avatar');

    this.container.innerHTML = `
      <div class="sb-garden-root">
        <canvas id="sb-garden-canvas" class="sb-garden-canvas"></canvas>
        <div id="sb-garden-overlay" class="sb-garden-overlay"></div>
      </div>
    `;
    this.canvas = this.container.querySelector<HTMLCanvasElement>('#sb-garden-canvas');
    if (this.canvas) {
      this.renderer?.destroy();
      this.renderer = new GardenRenderer(this.canvas, {
        onNpcTap: (npc, label) => {
          void this.handleNpcInteract(npc, label);
        },
        onActorTap: (actor) => {
          if (actor.aid === BUTLER_AID) {
            if (this.ownerAid === this.selfAid) this.deps.onButler(); // a friend's butler serves the friend
          } else this.deps.onProfile(actor.aid);
        },
        onButton: (b) => this.deps.onLink(b.linkType, b.detail),
      });
      this.renderer.setCdnHost(this.deps.cdnHost());
    }

    if (!this.client) {
      this.client = new GardenGatewayClient({
        onStatus: (st, detail) => {
          this.wsStatus = st;
          if (st === 'error' && detail) this.setNotice('err', detail);
          if (st === 'disconnected') this.deps.onLost();
          this.renderOverlay();
        },
        onEnter: (info) => {
          this.ownerAid = info.ownerAid;
          if (info.ownerAid === this.selfAid) {
            this.ownerName = this.selfName;
          }
          this.mapStem = info.mapStem;
          this.npcs = info.npcs;
          this.gardenMusic();
          this.remotePlayers = [];
          this.butler = null;
          this.gatherGame = null;
          this.footprintModalRows = null;

          const isOwner = this.ownerAid === this.selfAid;
          const spawnX = isOwner ? 30 : 34;
          const spawnY = isOwner ? 39 : 36;
          this.arrived = true;
          this.renderer?.setContext(isOwner, this.mapStem, this.npcs);
          this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance, spawnX, spawnY);
          this.renderOverlay();
        },
        onEnterRefused: (reason) => {
          this.arrived = true;
          this.setNotice('err', reason);
        },
        onRelay: (relay) => {
          if (relay.npcs.length > 0) {
            this.npcs = relay.npcs;
            this.gardenMusic();
          }
          this.remotePlayers = relay.players;
          this.butler = relay.butler ?? this.butler;
          this.gatherInfos = relay.gatherInfos;
          this.showFish();
          this.footprintPad = relay.footprint;
          const isOwner = this.ownerAid === this.selfAid;
          this.renderer?.setContext(isOwner, this.mapStem, this.npcs);
          this.renderer?.syncRemoteActors(
            [...relay.players, ...(this.butler ? [this.butler] : [])].map((p) => ({
              aid: p.aid,
              name: p.name,
              appearance: toAppearance(p.gender, p.skin, p.items),
              px: p.px,
              py: p.py,
            })),
          );
          this.renderOverlay();
        },
        onPlayerLeave: (aid) => {
          this.remotePlayers = this.remotePlayers.filter((p) => p.aid !== aid);
          this.renderer?.removeActor(aid);
          this.renderOverlay();
        },
        onPlayerMove: (aid, _curX, _curY, tgtX, tgtY) => {
          this.renderer?.moveRemoteActor(aid, tgtX, tgtY);
        },
        onPlayerAction: (aid, actionType) => {
          this.renderer?.playAction(aid, actionType);
        },
        onGatherReward: (reward) => {
          if (!this.gathering) soundEngine.playSfx(reward.kind === 1 ? 'fish_get' : 'reward');
          this.rewardPopup = reward;
          this.renderOverlay();
        },
        onFootprintUpdate: (pad) => {
          this.footprintPad = pad;
          this.renderOverlay();
        },
        onBalanceRefresh: () => {
          this.deps.onBalanceChanged();
        },
      });
    }

    this.renderOverlay();
    void gardenButtons().then((b) => this.renderer?.setButtons(b), () => undefined);
    void this.loadSelfAvatarAndConnect(desiredOwner);
  }

  unmount(): void {
    delete document.body.dataset.gardenOwner;
    document.body.removeAttribute('data-gathering');
    this.gathering = this.celebrated = false;
    this.renderer?.destroy();
    this.renderer = null;
    this.canvas = null;
    this.container = null;
    this.client?.disconnect();
    this.client = null;
    this.wsStatus = 'disconnected';
  }

  /** Syncs the HomeNew red dots without tearing down the overlay. */
  updateBadges(): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-garden-overlay');
    if (!host) return;
    const b = this.deps.badges();
    const show = (sel: string, on: boolean) => {
      const el = host.querySelector<HTMLElement>(sel);
      if (el) el.hidden = !on;
    };
    show('[data-dot="news"]', (b.NEWS || 0) + (b.ALERT || 0) > 0);
    show('[data-dot="quest"]', this.deps.questBadge());
    show('[data-dot="menu"]', (b.CHAT || 0) + (b.IFRD || 0) + (b.NFRD || 0) + (b.CSET || 0) + (b.FACE || 0) > 0);
  }

  reset(): void {
    this.unmount();
    this.selfAid = '';
    this.ownerAid = '';
    this.ownerName = '';
    this.npcs = [];
    this.remotePlayers = [];
    this.gatherInfos = [];
    this.notice = null;
    this.gatherGame = null;
    this.rewardPopup = null;
    this.footprintModalRows = null;
  }

  /** A request for the MENU's Garden screens, once the player's own Garden is open. */
  async request(msgid: number, body: Uint8Array, replyId: number): Promise<Uint8Array> {
    if (this.ownerAid !== this.selfAid) this.visitGarden(this.selfAid, this.selfName);
    for (let i = 0; i < 50 && (this.wsStatus !== 'ready' || this.ownerAid !== this.selfAid); i++) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!this.client || this.wsStatus !== 'ready') throw new Error('Garden not connected');
    return this.client.request(msgid, body, replyId);
  }

  /** Enters the own Garden again after its map or objects changed. */
  reload(): void {
    this.visitGarden(this.selfAid, this.selfName);
  }

  preview(swap: ReadonlyMap<string, string>): void {
    this.renderer?.preview(swap);
  }

  /** Owner of the Garden currently open (or `selfAid` while entering own Garden). */
  get currentOwnerAid(): string {
    return this.ownerAid || this.selfAid;
  }

  /** Whether the scene can be shown: entered with everything loaded, or not coming. */
  get ready(): boolean {
    return this.wsStatus === 'error' || (this.arrived && (this.renderer?.settled ?? true));
  }

  visitGarden(ownerAid: string, ownerName?: string): void {
    const change = () => {
      const wanted = ++this.visit;
      this.footprintModalRows = null;
      this.notice = null;
      this.ownerName = ownerName || (ownerAid === this.selfAid ? this.selfName : 'Avatar');
      this.arrived = false;
      this.client?.connectAndEnter(ownerAid);
      if (!ownerName && ownerAid !== this.selfAid) {
        void fetchProfile(ownerAid).then((p) => {
          if (wanted !== this.visit) return; // gone elsewhere meanwhile
          this.ownerName = p.name;
          this.renderOverlay();
        }, () => undefined);
      }
      this.renderOverlay();
    };
    transition.run(ownerAid === this.selfAid ? 'mygarden' : 'garden', change, () => this.ready);
  }

  private async loadSelfAvatarAndConnect(desiredOwner: string): Promise<void> {
    try {
      const info = await fetchAvatarInfo(this.selfAid);
      this.selfName = info.name || this.selfName;
      if (desiredOwner === this.selfAid) {
        this.ownerName = this.selfName;
      }
      this.selfAppearance = {
        animal: info.gender === 'ANIMAL',
        skin: skinNumber(info.skin),
        items: info.items.map((it) => ({
          code: it.cd,
          dyes: it.colorAndTransparencies,
        })),
      };
      transition.setAvatar(this.selfAppearance);
    } catch {
      // Proceed with basic body rig if avatar info transiently fails
    }
    this.client?.connectAndEnter(desiredOwner);
  }

  /** The list names its visitors but has no pictures. */
  private async loadVisitorPhotos(rows: FootprintRow[]): Promise<void> {
    // ponytail: the first 20 only, one profile each; page them if longer lists matter
    const aids = rows.slice(0, 20).map((r) => r.aid).filter((aid) => !this.visitorPhotos.has(aid));
    await Promise.all(
      [...new Set(aids)].map(async (aid) => {
        const p = await fetchProfile(aid).catch(() => null);
        const photo = p && resolveProfilePhotoUrl(p.obsProfileImagePath, p.profileImageUrl);
        if (photo) this.visitorPhotos.set(aid, photo);
      }),
    );
    if (aids.length && this.footprintModalRows) this.renderOverlay();
  }

  private setNotice(kind: 'ok' | 'err', text: string): void {
    this.notice = { kind, text };
    this.renderOverlay();
  }

  private async handleNpcInteract(npc: GardenNpc, label: GardenNpcLabel): Promise<void> {
    if (label.kind === 'house') {
      this.deps.onRoom(this.ownerAid || this.selfAid);
      return;
    }
    if (label.kind === 'warp') {
      this.deps.onNavigateTab('square');
      return;
    }
    if (label.kind === 'mailbox') {
      if (this.ownerAid === this.selfAid) this.deps.onMailbox();
      else this.setNotice('err', 'Check your Mailbox from My Garden!');
      return;
    }
    if (label.kind === 'footprints') {
      await this.handleFootprintAction();
      return;
    }
    if (label.kind === 'hole') void this.handleRandomVisit();
    else if (label.kind === 'bell') {
      if (this.ownerAid === this.selfAid) this.deps.onNeighborCall();
      else this.setNotice('err', 'You can call Neighbors from My Garden!');
    } else if (LINKS[label.kind]) this.deps.onLink(LINKS[label.kind]!, '');
    else if (label.actionType) await this.startGather(npc, label);
  }

  /** While a gramophone stands in the Garden, its own record is the music (`NaGardenScene::PlayInteriorBGM` 0x1f963f0). */
  private gardenMusic(): void {
    const player = this.npcs.find((n) => classifyGardenNpc(n).kind === 'music');
    const base = player && itemAssetBasePath(player.hostCode);
    soundEngine.setGardenRecord(base ? `${base}/BGM.ogg` : '');
  }

  private async handleFootprintAction(): Promise<void> {
    if (!this.client || !this.ownerAid) return;
    try {
      const res = await this.client.interactFootprints(this.ownerAid);
      this.footprintPad = res.pad;
      if (this.ownerAid === this.selfAid) {
        this.footprintModalRows = res.list;
        void this.loadVisitorPhotos(res.list);
        this.renderOverlay();
        return;
      }
      if (res.result === 0) {
        this.setNotice('ok', `${this.selfName} has left Footprints!`);
      } else if (res.result === FOOTPRINT_ALREADY_LEFT) {
        this.setNotice('err', footprintWait(res.pad.resetUnix));
      } else {
        this.setNotice('err', 'An error has occurred. Please try again.');
      }
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private async startGather(npc: GardenNpc, label: GardenNpcLabel): Promise<void> {
    if (!this.client || !label.actionType) return;
    this.notice = null;
    try {
      const res = await this.client.beginGather(npc.serial, label.actionType);
      if (res.gatherInfo) {
        this.upsertGatherInfo(res.gatherInfo);
      }
      if (!res.ok) {
        this.setNotice('err', "You've been busy. Take a break for now!");
        return;
      }
      if (label.kind !== 'fish') return this.playGather(npc, res.grade + 1, res.gatherInfo?.timeoutSec || 10);
      const requiredTaps = 1;
      this.gatherGame = {
        npc,
        label,
        requiredTaps,
        taps: 0,
        busy: false,
      };
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  /** Ore and crystal are games in the scene; the screen's own buttons step aside. */
  private playGather(npc: GardenNpc, stages: number, seconds: number): void {
    const { client, renderer } = this;
    if (!client || !renderer) return;
    this.gathering = true;
    this.renderOverlay();
    renderer.playGather(npc, stages, seconds * 1000, () => client.doGatherTouch(npc.serial), (won) => {
      const end = client.endGather().then((r) => r.gatherInfo && this.upsertGatherInfo(r.gatherInfo), () => undefined);
      // The avatar rejoices or sulks for a moment; a reward then waits for its OK.
      void Promise.all([end, new Promise((r) => setTimeout(r, won ? 1500 : 1700))]).then(() => {
        this.celebrated = true;
        if (!this.rewardPopup) this.leaveGather();
        else {
          soundEngine.playSfx('reward');
          this.renderOverlay();
        }
      });
    });
  }

  private leaveGather(): void {
    this.gathering = this.celebrated = false;
    this.rewardPopup = null;
    this.renderer?.endGather();
    this.renderOverlay();
  }

  private async handleGatherTap(): Promise<void> {
    const g = this.gatherGame;
    if (!g || g.busy || !this.client) return;
    g.busy = true;
    this.renderOverlay();
    try {
      const ok = await this.client.doGatherTouch(g.npc.serial);
      if (!ok) {
        this.gatherGame = null;
        this.renderOverlay();
        return;
      }
      soundEngine.playSfx(g.label.kind === 'fish' ? 'fish_hit' : 'gather');
      g.taps++;
      if (g.taps >= g.requiredTaps) {
        const end = await this.client.endGather();
        if (end.gatherInfo) {
          this.upsertGatherInfo(end.gatherInfo);
        }
        this.gatherGame = null;
      } else {
        g.busy = false;
      }
    } catch (err) {
      this.gatherGame = null;
      this.setNotice('err', errorText(err));
    } finally {
      this.renderOverlay();
    }
  }

  private async cancelGather(): Promise<void> {
    if (this.gathering) {
      this.leaveGather();
      await this.client?.endGather().catch(() => {});
      return;
    }
    if (!this.gatherGame) return;
    this.gatherGame = null;
    this.renderOverlay();
    await this.client?.endGather().catch(() => {});
  }

  private showFish(): void {
    const fish = this.gatherInfos.find((g) => g.kind === 1);
    this.renderer?.setFish(fish?.canGather ? fish.rest : 0);
    this.renderer?.setGatherable(this.gatherInfos.find((g) => g.kind !== 1)?.canGather ?? true);
  }

  private upsertGatherInfo(next: GatherStatusInfo): void {
    const idx = this.gatherInfos.findIndex((x) => x.kind === next.kind);
    if (idx >= 0) this.gatherInfos[idx] = next;
    else this.gatherInfos.push(next);
    // Cherry's Garden gather allowance is shared per Garden across Fish/Essence/Ore.
    for (const info of this.gatherInfos) {
      info.rest = next.rest;
      info.max = next.max;
      info.canGather = next.canGather;
    }
    this.showFish();
  }

  private async handleRandomVisit(): Promise<void> {
    try {
      const { hostAvatarId: host } = await api<{ hostAvatarId?: string }>('/v4/room/random/hostaid');
      if (!host) {
        this.setNotice('err', 'Unable to visit a Garden due to too many PLAY-ers visiting. Please wait a moment and try again.');
        return;
      }
      this.visitGarden(host);
    } catch {
      this.setNotice('err', 'An error has occurred. Please try again.');
    }
  }

  private renderOverlay(): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-garden-overlay');
    if (host) keepFocus(host, () => this.drawOverlay(host));
  }

  private drawOverlay(host: HTMLElement): void {

    const isOwner = !this.ownerAid || this.ownerAid === this.selfAid;
    document.body.dataset.gardenOwner = isOwner ? 'self' : 'other';
    document.body.toggleAttribute('data-gathering', this.gathering);
    const b = this.deps.badges();
    const newsDot = (b.NEWS || 0) + (b.ALERT || 0) > 0;
    const questDot = this.deps.questBadge();
    const menuDot = (b.CHAT || 0) + (b.IFRD || 0) + (b.NFRD || 0) + (b.CSET || 0) + (b.FACE || 0) > 0;
    const gatherRest = this.gatherInfos[0]?.rest ?? 0;
    const gatherMax = this.gatherInfos[0]?.max ?? 0;

    const gatherSpotsByKind = new Map<string, { npc: GardenNpc; label: GardenNpcLabel }>();
    for (const npc of this.npcs) {
      const label = classifyGardenNpc(npc);
      if (label.actionType && !gatherSpotsByKind.has(label.kind)) {
        gatherSpotsByKind.set(label.kind, { npc, label });
      }
    }
    const gatherSpots = [...gatherSpotsByKind.values()];
    const otherSpots = this.npcs
      .map((npc) => ({ npc, label: classifyGardenNpc(npc) }))
      .filter(({ label }) => label.title && !label.actionType && label.kind !== 'mailbox' && label.kind !== 'footprints');

    const fpNpc = this.npcs.find((n) => n.npcIndex === NPC_FOOTPRINTS);

    const title = isOwner ? '' : `${this.ownerName}'s Garden`;
    const newPrints = isOwner ? this.footprintPad.newCount : 0;
    host.innerHTML = `
      <div class="sb-garden-bar-top">
        ${isOwner ? '' : backButton('garden-btn-back', 'Back', 'lp-phone-only')}
        <div class="lp-title">
          <strong>${esc(title)}</strong>
          ${this.wsStatus === 'ready' ? '' : `<span>${this.wsStatus === 'error' ? 'Cannot connect to server.' : 'Connecting to the server...'}</span>`}
        </div>
        <div class="sb-garden-top-actions lp-garden-top">
          ${
            isOwner
              ? `<button id="garden-btn-news" class="lp-news" type="button" aria-label="News">${art('/ui_assets/UIImage_hd/homenew_topmenu_news.png')}<i class="lp-notidot" data-dot="news" ${newsDot ? '' : 'hidden'}></i></button><button id="garden-btn-quest" class="lp-news" type="button" aria-label="Quest">${art('/ui_assets/UIImage_hd/homenew_topmenu_quest.png')}<i class="lp-notidot" data-dot="quest" ${questDot ? '' : 'hidden'}></i></button>`
              : `<button id="garden-btn-quest" class="lp-news lp-phone-only" type="button" aria-label="Quest">${art('/ui_assets/UIImage_hd/homenew_topmenu_quest.png')}<i class="lp-notidot" data-dot="quest" ${questDot ? '' : 'hidden'}></i></button><button id="garden-btn-home" class="lp-top lp-desk-only" type="button">${icon('myroom_ic_home')}To Garden</button>`
          }
        </div>
      </div>

      ${
        isOwner
          ? `<button id="garden-btn-menu" class="lp-home-menu lp-phone-only" type="button" aria-label="MENU" aria-haspopup="dialog">${art('/ui_assets/UIImage_hd/homenew_btn_menu.png')}<i class="lp-notidot" data-dot="menu" ${menuDot ? '' : 'hidden'}></i></button>`
          : ''
      }

      ${this.notice ? `<div class="sb-garden-toast" data-kind="${this.notice.kind}" role="status">${esc(this.notice.text)}</div>` : ''}

      <div class="lp-sr">
        ${isOwner ? '<button id="garden-btn-mailbox" type="button">Mailbox</button>' : ''}
        <button id="garden-btn-footprints" type="button">Footprints${newPrints ? ` (${newPrints})` : ''}</button>
        ${gatherSpots
          .map((s) => `<button type="button" data-gather-serial="${s.npc.serial}">${esc(s.label.title)}</button>`)
          .join('')}
        ${otherSpots.map((s) => `<button type="button" data-spot="${s.npc.serial}">${esc(s.label.title)}</button>`).join('')}
      </div>

      ${
        this.gatherGame
          ? `
        <div class="sb-modal-backdrop">
          <div class="sb-garden-modal">
            <h3>${esc(this.gatherGame.label.title)}</h3>
            ${this.gatherGame.label.icon ? art(this.gatherGame.label.icon, 'lp-modal-art') : ''}
            <p class="sb-garden-modal-sub">${gatherMax > 0 ? `${gatherRest} / ${gatherMax}` : ''}</p>
            <div class="sb-gather-progress">
              <div class="sb-gather-fill" style="width:${Math.round((this.gatherGame.taps / this.gatherGame.requiredTaps) * 100)}%"></div>
            </div>
            <div class="sb-btn-row">
              <button id="gather-btn-tap" class="lp-btn lp-btn-green" type="button" ${this.gatherGame.busy ? 'disabled' : ''}>
                ${this.gatherGame.label.kind === 'fish' ? 'Fish' : 'Collect'}
              </button>
              <button id="gather-btn-cancel" class="lp-btn lp-btn-white" type="button">Cancel</button>
            </div>
          </div>
        </div>
      `
          : ''
      }

      ${
        this.gathering && !this.celebrated
          ? `<button id="gather-close" class="lp-gather-close" type="button" aria-label="Close">${art('/ui_assets/UIImage_hd/square_pepper_growing_close.png')}</button>`
          : ''
      }

      ${
        this.rewardPopup && (this.celebrated || !this.gathering)
          ? `
        <div class="lp-prize" role="dialog" aria-label="Item received!">
          <canvas class="lp-prize-light" width="640" height="640"></canvas>
          <span class="lp-prize-item">${art(resolveAssetUrl(this.rewardPopup.imageUrl, this.deps.cdnHost()))}</span>
          <h3>${esc(this.rewardPopup.name)}</h3>
          <p>×${this.rewardPopup.count}${this.rewardPopup.length > 0 ? ` (${this.rewardPopup.length} cm)` : ''}</p>
          <small>${art('/ui_assets/UIImage_hd/craft_result_notice_white.png')}You can view your new item in your Bag.</small>
          <button id="gather-reward-ok" class="lp-gather-close" type="button" aria-label="OK">${art('/ui_assets/UIImage_hd/square_pepper_growing_close.png')}</button>
        </div>
      `
          : ''
      }

      ${
        this.footprintModalRows !== null
          ? `
        <div class="sb-modal-backdrop" id="garden-fp-backdrop">
          <div class="lp-visit-popup" role="dialog" aria-modal="true" aria-label="Footprints List">
            <button id="garden-fp-close" class="lp-visit-close" type="button" aria-label="Close">${art('/ui_assets/UIImage_hd/homenew_visiterpopup_btn_close.png')}</button>
            <div class="lp-visit-head">${art('/ui_assets/UIImage_hd/homenew_visiterpopup_title.png')}</div>
            <div class="lp-visit-list" data-keep="visitors">
              ${
                this.footprintModalRows.length === 0
                  ? `<div class="lp-visit-empty">
                       ${art('/ui_assets/UIImage_hd/homenew_visiterpopup_err_cherry.png')}
                       <p>No record of Footprints.<br />Would you like to go leave Footprints on a friends Garden?</p>
                     </div>`
                  : this.footprintModalRows
                      .map(
                        (row) => `
                      <div class="lp-visit-cell">
                        <button class="lp-visit-ava" type="button" data-fp-profile="${esc(row.aid)}" aria-label="${esc(row.name)}">
                          <span class="sb-ava-circle">${art(this.visitorPhotos.get(row.aid) ?? '/ui_assets/UIImage_hd/homenew_profile_thum.png')}</span>
                          ${row.isNew ? art('/ui_assets/UIImage_hd/homenew_visiterpopup_list_thum_newicon.png', 'lp-visit-new') : ''}
                        </button>
                        <button class="lp-visit-heart" type="button" aria-label="Give Hearts" data-fp-heart="${esc(row.aid)}">${art('/ui_assets/UIImage_hd/profile_popup_ico_heart.png')}</button>
                        <div class="lp-visit-info">
                          <strong>${esc(row.name)}</strong>
                          <small>${esc(formatElapsed(row.elapsedSec))}</small>
                        </div>
                        <button class="lp-visit-go" type="button" aria-label="Visit ${esc(row.name)}" data-visit-aid="${esc(row.aid)}" data-visit-name="${esc(row.name)}">${art('/ui_assets/UIImage_hd/homenew_visiterpopup_btn_visit01.png')}</button>
                      </div>
                    `,
                      )
                      .join('')
              }
            </div>
          </div>
        </div>
      `
          : ''
      }
    `;

    host.querySelector('#garden-btn-home')?.addEventListener('click', () => {
      this.visitGarden(this.selfAid, this.selfName);
    });
    host.querySelector('#garden-btn-back')?.addEventListener('click', () => {
      this.visitGarden(this.selfAid, this.selfName);
    });
    host.querySelector('#garden-btn-menu')?.addEventListener('click', () => this.deps.onMenu());
    host.querySelector('#garden-btn-quest')?.addEventListener('click', () => this.deps.onQuest());
    host.querySelector('#garden-btn-news')?.addEventListener('click', () => this.deps.onNews());
    host.querySelector('#garden-btn-mailbox')?.addEventListener('click', () => this.deps.onMailbox());
    host.querySelector('#garden-btn-footprints')?.addEventListener('click', () => {
      const act = () => void this.handleFootprintAction();
      if (fpNpc && this.renderer) this.renderer.approach(fpNpc, act);
      else act();
    });

    host.querySelectorAll<HTMLButtonElement>('[data-gather-serial]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ser = Number(btn.dataset.gatherSerial);
        const found = gatherSpots.find((s) => s.npc.serial === ser);
        if (found) {
          this.renderer?.approach(found.npc, () => void this.startGather(found.npc, found.label));
        }
      });
    });

    host.querySelectorAll<HTMLElement>('[data-spot]').forEach((b) =>
      b.addEventListener('click', () => this.renderer?.use(otherSpots.find((s) => String(s.npc.serial) === b.dataset.spot)!.npc)),
    );

    host.querySelector('#gather-btn-tap')?.addEventListener('click', () => {
      void this.handleGatherTap();
    });
    host.querySelector('#gather-close')?.addEventListener('click', () => void this.cancelGather());
    host.querySelector('#gather-btn-cancel')?.addEventListener('click', () => {
      void this.cancelGather();
    });
    const light = host.querySelector<HTMLCanvasElement>('.lp-prize-light');
    if (light) this.renderer?.shine(light);
    host.querySelector('#gather-reward-ok')?.addEventListener('click', () => {
      if (this.gathering) return this.leaveGather();
      this.rewardPopup = null;
      this.renderOverlay();
    });
    host.querySelector('#garden-fp-close')?.addEventListener('click', () => {
      this.footprintModalRows = null;
      this.renderOverlay();
    });
    host.querySelector('#garden-fp-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.footprintModalRows = null;
        this.renderOverlay();
      }
    });

    host.querySelectorAll<HTMLButtonElement>('[data-fp-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.fpProfile;
        if (aid) this.deps.onProfile(aid);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-visit-aid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.visitAid;
        const name = btn.dataset.visitName;
        if (aid) this.visitGarden(aid, name);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-fp-heart]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = btn.dataset.fpHeart;
        if (!aid) return;
        void sendHeart(aid)
          .then(() => {
            soundEngine.playSfx('heart');
            this.deps.onBalanceChanged();
            this.setNotice('ok', 'You gave a Heart!');
          })
          .catch((e) => {
            this.setNotice('err', errorText(e));
          });
      });
    });
  }
}
