import { soundEngine } from '../audio/soundEngine';
import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { fetchAvatarInfo } from '../net/avatarApi';
import {
  FOOTPRINT_ALREADY_LEFT,
  GardenGatewayClient,
  NPC_FOOTPRINTS,
  fetchRandomGardenHost,
  type FootprintPadState,
  type FootprintRow,
  type GardenNpc,
  type GardenRemotePlayer,
  type GatherRewardEvent,
  type GatherStatusInfo,
} from '../net/gardenWs';
import { REL_FRIENDS, fetchFriendsSync, sendHeart, type BuddyEntry } from '../net/socialApi';
import { GardenRenderer, classifyGardenNpc, type GardenNpcLabel } from '../world/gardenRenderer';

export interface GardenControllerDeps {
  cdnHost: () => string;
  onBalanceChanged: () => void;
  onNavigateTab: (tab: 'room' | 'square' | 'dm') => void;
}

interface ActiveGatherGame {
  npc: GardenNpc;
  label: GardenNpcLabel;
  requiredTaps: number;
  taps: number;
  busy: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatElapsed(sec: number): string {
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}

function toAppearance(
  gender: string,
  skin: string,
  items: Array<{ itemCode: string; colorAndTransparencies?: Array<{ colorCode: string; transparency: number }> }>,
): AvatarAppearance {
  return {
    animal: gender === 'ANIMAL' || gender === 'A',
    skin: Number.parseInt(skin || '1', 10) || 1,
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
  private selfAppearance: AvatarAppearance = { animal: false, skin: 1, items: [] };

  private ownerAid = '';
  private ownerName = '';
  private mapStem = '';
  private wsStatus: 'disconnected' | 'connecting' | 'ready' | 'error' = 'disconnected';
  private npcs: GardenNpc[] = [];
  private remotePlayers: GardenRemotePlayer[] = [];
  private gatherInfos: GatherStatusInfo[] = [];
  private footprintPad: FootprintPadState = { viewIcon: false, newCount: 0, resetUnix: 0 };

  private notice: { kind: 'ok' | 'err'; text: string } | null = null;
  private gatherGame: ActiveGatherGame | null = null;
  private rewardPopup: GatherRewardEvent | null = null;
  private visitModalOpen = false;
  private visitFriends: BuddyEntry[] = [];
  private visitLoading = false;
  private footprintModalRows: FootprintRow[] | null = null;

  constructor(deps: GardenControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string, selfName: string, targetOwnerAid?: string, targetOwnerName?: string): void {
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || `Avatar #${selfAid}`;
    const desiredOwner = targetOwnerAid || this.ownerAid || selfAid;
    this.ownerName = targetOwnerName || (desiredOwner === selfAid ? this.selfName : `Avatar #${desiredOwner}`);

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
          this.setNotice('ok', `${actor.name} (Avatar #${actor.aid}) is in this Garden!`);
        },
      });
      this.renderer.setCdnHost(this.deps.cdnHost());
    }

    if (!this.client) {
      this.client = new GardenGatewayClient({
        onStatus: (st, detail) => {
          this.wsStatus = st;
          if (st === 'error' && detail) {
            this.setNotice('err', detail);
          }
          this.renderOverlay();
        },
        onEnter: (info) => {
          this.ownerAid = info.ownerAid;
          if (info.ownerAid === this.selfAid) {
            this.ownerName = this.selfName;
          }
          this.mapStem = info.mapStem;
          this.npcs = info.npcs;
          this.remotePlayers = [];
          this.gatherGame = null;
          this.footprintModalRows = null;

          const isOwner = this.ownerAid === this.selfAid;
          const spawnX = isOwner ? 30 : 34;
          const spawnY = isOwner ? 39 : 36;
          this.renderer?.setContext(isOwner, this.mapStem, this.npcs, this.footprintPad);
          this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance, spawnX, spawnY);
          this.renderOverlay();
        },
        onEnterRefused: (reason) => {
          this.setNotice('err', reason);
        },
        onRelay: (relay) => {
          if (relay.npcs.length > 0) {
            this.npcs = relay.npcs;
          }
          this.remotePlayers = relay.players;
          this.gatherInfos = relay.gatherInfos;
          this.footprintPad = relay.footprint;
          const isOwner = this.ownerAid === this.selfAid;
          this.renderer?.setContext(isOwner, this.mapStem, this.npcs, this.footprintPad);
          this.renderer?.syncRemoteActors(
            relay.players.map((p) => ({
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
        onPlayerMove: (aid, curX, curY, tgtX, tgtY) => {
          this.renderer?.moveRemoteActor(aid, curX, curY, tgtX, tgtY);
        },
        onPlayerAction: (aid, actionType) => {
          this.renderer?.playRemoteAction(aid, actionType);
        },
        onGatherReward: (reward) => {
          soundEngine.playSfx(reward.kind === 1 ? 'fish_get' : 'reward');
          this.rewardPopup = reward;
          this.renderOverlay();
        },
        onFootprintUpdate: (pad) => {
          this.footprintPad = pad;
          this.renderer?.setFootprintPad(pad);
          this.renderOverlay();
        },
        onBalanceRefresh: () => {
          this.deps.onBalanceChanged();
        },
      });
    }

    this.renderOverlay();
    void this.loadSelfAvatarAndConnect(desiredOwner);
  }

  unmount(): void {
    this.renderer?.destroy();
    this.renderer = null;
    this.canvas = null;
    this.container = null;
    this.client?.disconnect();
    this.client = null;
    this.wsStatus = 'disconnected';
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
    this.visitModalOpen = false;
    this.footprintModalRows = null;
  }

  visitGarden(ownerAid: string, ownerName?: string): void {
    soundEngine.playSfx('visit');
    this.visitModalOpen = false;
    this.footprintModalRows = null;
    this.notice = null;
    this.ownerName = ownerName || (ownerAid === this.selfAid ? this.selfName : `Avatar #${ownerAid}`);
    this.client?.connectAndEnter(ownerAid);
    this.renderOverlay();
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
        skin: Number.parseInt(info.skin || '1', 10) || 1,
        items: info.items.map((it) => ({
          code: it.cd,
          dyes: it.colorAndTransparencies,
        })),
      };
    } catch {
      // Proceed with basic body rig if avatar info transiently fails
    }
    this.client?.connectAndEnter(desiredOwner);
  }

  private setNotice(kind: 'ok' | 'err', text: string): void {
    this.notice = { kind, text };
    this.renderOverlay();
  }

  private async handleNpcInteract(npc: GardenNpc, label: GardenNpcLabel): Promise<void> {
    if (label.kind === 'house') {
      this.deps.onNavigateTab('room');
      return;
    }
    if (label.kind === 'warp') {
      this.deps.onNavigateTab('square');
      return;
    }
    if (label.kind === 'mailbox') {
      this.setNotice(
        'ok',
        this.ownerAid === this.selfAid
          ? 'Your Mailbox is ready! Gift delivery arrives in a later phase.'
          : 'Check your Mailbox from My Garden!',
      );
      return;
    }
    if (label.kind === 'footprints') {
      await this.handleFootprintAction();
      return;
    }
    if (label.actionType) {
      await this.startGather(npc, label);
    }
  }

  private async handleFootprintAction(): Promise<void> {
    if (!this.client || !this.ownerAid) return;
    try {
      const res = await this.client.interactFootprints(this.ownerAid);
      this.footprintPad = res.pad;
      this.renderer?.setFootprintPad(res.pad);
      if (this.ownerAid === this.selfAid) {
        this.footprintModalRows = res.list;
        this.renderOverlay();
        return;
      }
      if (res.result === 0) {
        this.setNotice('ok', `Left Footprints in ${this.ownerName}'s Garden!`);
      } else if (res.result === FOOTPRINT_ALREADY_LEFT) {
        this.setNotice('err', 'You already left Footprints here today.');
      } else {
        this.setNotice('err', 'Unable to leave Footprints right now.');
      }
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Footprint request failed.');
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
        this.setNotice('err', 'Daily gathering limit reached in this Garden!');
        return;
      }
      const requiredTaps = label.kind === 'ore' ? 6 : label.kind === 'essence' ? 2 : 1;
      this.gatherGame = {
        npc,
        label,
        requiredTaps,
        taps: 0,
        busy: false,
      };
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Unable to start gathering.');
    }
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
        this.setNotice('err', 'Gather cancelled.');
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
        this.setNotice('ok', `${g.label.title} gathered!`);
      } else {
        g.busy = false;
      }
    } catch (err) {
      this.gatherGame = null;
      this.setNotice('err', err instanceof Error ? err.message : 'Gather failed.');
    } finally {
      this.renderOverlay();
    }
  }

  private async cancelGather(): Promise<void> {
    if (!this.gatherGame) return;
    this.gatherGame = null;
    this.renderOverlay();
    await this.client?.endGather().catch(() => {});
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
  }

  private async openVisitModal(): Promise<void> {
    this.visitModalOpen = true;
    this.visitLoading = true;
    this.renderOverlay();
    try {
      const data = await fetchFriendsSync();
      this.visitFriends = data.buddyList.filter((b) => b.status === REL_FRIENDS);
    } catch {
      this.visitFriends = [];
    } finally {
      this.visitLoading = false;
      this.renderOverlay();
    }
  }

  private async handleRandomVisit(): Promise<void> {
    try {
      const host = await fetchRandomGardenHost();
      if (!host) {
        this.setNotice('err', 'No other open Garden found right now.');
        return;
      }
      this.visitGarden(host);
    } catch {
      this.setNotice('err', 'Random Garden lookup failed.');
    }
  }

  private renderOverlay(): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-garden-overlay');
    if (!host) return;

    const isOwner = !this.ownerAid || this.ownerAid === this.selfAid;
    const totalPresent = 1 + this.remotePlayers.length;
    const gatherRest = this.gatherInfos[0]?.rest ?? 0;
    const gatherMax = this.gatherInfos[0]?.max ?? 0;

    const gatherSpotsByKind = new Map<string, { npc: GardenNpc; label: GardenNpcLabel }>();
    for (const npc of this.npcs) {
      const label = classifyGardenNpc(npc, isOwner, this.footprintPad);
      if (label.actionType && !gatherSpotsByKind.has(label.kind)) {
        gatherSpotsByKind.set(label.kind, { npc, label });
      }
    }
    const gatherSpots = [...gatherSpotsByKind.values()];

    const fpNpc = this.npcs.find((n) => n.npcIndex === NPC_FOOTPRINTS);

    host.innerHTML = `
      <div class="sb-garden-bar-top">
        <div class="sb-garden-pill">
          <strong>${escapeHtml(isOwner ? `${this.selfName}'s Garden` : `${this.ownerName}'s Garden`)}</strong>
          <span>${totalPresent} here · ${this.wsStatus === 'ready' ? (this.mapStem || 'Live') : this.wsStatus}</span>
        </div>
        <div class="sb-garden-top-actions">
          ${
            !isOwner
              ? `<button id="garden-btn-home" class="lp-btn lp-btn-green lp-btn-xs" type="button">My Garden</button>`
              : ''
          }
          <button id="garden-btn-visit" class="lp-btn lp-btn-blue lp-btn-xs" type="button">Visit</button>
          <button id="garden-btn-recenter" class="lp-btn lp-btn-white lp-btn-xs" type="button">Center</button>
        </div>
      </div>

      ${
        this.notice
          ? `<div class="sb-garden-toast" data-kind="${this.notice.kind}">${escapeHtml(this.notice.text)}</div>`
          : ''
      }

      <div class="sb-garden-bar-bottom">
        <div class="sb-garden-actions-row">
          <button id="garden-btn-footprints" class="lp-btn lp-btn-coral lp-btn-xs" type="button">
            🐾 ${isOwner ? 'Footprints' : 'Leave Footprint'}${
              isOwner && this.footprintPad.newCount > 0 ? ` (${this.footprintPad.newCount})` : ''
            }
          </button>
          ${gatherSpots
            .map(
              (s) => `
              <button class="lp-btn lp-btn-white lp-btn-xs" type="button" data-gather-serial="${s.npc.serial}">
                ${escapeHtml(s.label.title)}
              </button>
            `,
            )
            .join('')}
          ${
            gatherMax > 0
              ? `<span class="sb-garden-counter">Gather ${gatherRest}/${gatherMax}</span>`
              : ''
          }
        </div>
      </div>

      ${
        this.gatherGame
          ? `
        <div class="sb-modal-backdrop">
          <div class="sb-garden-modal">
            <h3>${escapeHtml(this.gatherGame.label.title)} Gathering</h3>
            <p class="sb-garden-modal-sub">Tap to gather! (${this.gatherGame.taps} / ${this.gatherGame.requiredTaps})</p>
            <div class="sb-gather-progress">
              <div class="sb-gather-fill" style="width:${Math.round((this.gatherGame.taps / this.gatherGame.requiredTaps) * 100)}%"></div>
            </div>
            <div class="sb-btn-row">
              <button id="gather-btn-tap" class="lp-btn lp-btn-green" type="button" ${this.gatherGame.busy ? 'disabled' : ''}>
                ${this.gatherGame.label.kind === 'fish' ? 'Catch!' : 'Tap!'}
              </button>
              <button id="gather-btn-cancel" class="lp-btn lp-btn-white" type="button">Cancel</button>
            </div>
          </div>
        </div>
      `
          : ''
      }

      ${
        this.rewardPopup
          ? `
        <div class="sb-modal-backdrop">
          <div class="sb-garden-modal">
            <h3>Gathered!</h3>
            <p class="sb-garden-reward-name">${escapeHtml(this.rewardPopup.name)}${
              this.rewardPopup.length > 0 ? ` (${this.rewardPopup.length} cm)` : ''
            } ×${this.rewardPopup.count}</p>
            <div class="sb-btn-row">
              <button id="gather-reward-ok" class="lp-btn lp-btn-green" type="button">Awesome!</button>
            </div>
          </div>
        </div>
      `
          : ''
      }

      ${
        this.visitModalOpen
          ? `
        <div class="sb-modal-backdrop" id="garden-visit-backdrop">
          <div class="sb-garden-modal">
            <div class="sb-modal-head-row">
              <h3>Visit a Garden</h3>
              <button id="garden-visit-close" class="lp-btn lp-btn-white lp-btn-xs" type="button">Close</button>
            </div>
            <div class="sb-btn-row" style="margin-bottom:10px">
              <button id="garden-btn-random" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Random Garden</button>
              ${
                !isOwner
                  ? `<button id="garden-btn-own-modal" class="lp-btn lp-btn-green lp-btn-sm" type="button">My Garden</button>`
                  : ''
              }
            </div>
            <div class="sb-visit-list">
              ${
                this.visitLoading
                  ? `<p class="sb-hint">Loading friends…</p>`
                  : this.visitFriends.length === 0
                    ? `<p class="sb-hint">Add friends in the Chat tab to visit their Gardens!</p>`
                    : this.visitFriends
                        .map(
                          (f) => `
                        <div class="sb-visit-row">
                          <span><strong>${escapeHtml(f.avatarName)}</strong> <small>#${escapeHtml(String(f.avatarNo))}</small></span>
                          <button class="lp-btn lp-btn-green lp-btn-xs" type="button" data-visit-aid="${escapeHtml(String(f.avatarNo))}" data-visit-name="${escapeHtml(f.avatarName)}">Visit</button>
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

      ${
        this.footprintModalRows !== null
          ? `
        <div class="sb-modal-backdrop" id="garden-fp-backdrop">
          <div class="sb-garden-modal">
            <div class="sb-modal-head-row">
              <h3>Garden Footprints</h3>
              <button id="garden-fp-close" class="lp-btn lp-btn-white lp-btn-xs" type="button">Close</button>
            </div>
            <div class="sb-visit-list">
              ${
                this.footprintModalRows.length === 0
                  ? `<p class="sb-hint">No visitor footprints yet! Invite a friend to visit your Garden.</p>`
                  : this.footprintModalRows
                      .map(
                        (row) => `
                      <div class="sb-visit-row">
                        <span>
                          <strong>${row.isNew ? '● ' : ''}${escapeHtml(row.name)}</strong>
                          <small>${escapeHtml(formatElapsed(row.elapsedSec))}</small>
                        </span>
                        <div class="sb-friend-actions">
                          <button class="lp-btn lp-btn-coral lp-btn-xs" type="button" data-fp-heart="${escapeHtml(row.aid)}">♥</button>
                          <button class="lp-btn lp-btn-green lp-btn-xs" type="button" data-visit-aid="${escapeHtml(row.aid)}" data-visit-name="${escapeHtml(row.name)}">Visit</button>
                        </div>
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
    host.querySelector('#garden-btn-own-modal')?.addEventListener('click', () => {
      this.visitGarden(this.selfAid, this.selfName);
    });
    host.querySelector('#garden-btn-visit')?.addEventListener('click', () => {
      void this.openVisitModal();
    });
    host.querySelector('#garden-btn-recenter')?.addEventListener('click', () => {
      this.renderer?.recenter();
    });
    host.querySelector('#garden-btn-footprints')?.addEventListener('click', () => {
      if (fpNpc) {
        this.renderer?.walkLocalToPx(fpNpc.px, fpNpc.py - 32);
      }
      void this.handleFootprintAction();
    });

    host.querySelectorAll<HTMLButtonElement>('[data-gather-serial]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ser = Number(btn.dataset.gatherSerial);
        const found = gatherSpots.find((s) => s.npc.serial === ser);
        if (found) {
          this.renderer?.walkLocalToPx(found.npc.px, found.npc.py - 32);
          void this.startGather(found.npc, found.label);
        }
      });
    });

    host.querySelector('#gather-btn-tap')?.addEventListener('click', () => {
      void this.handleGatherTap();
    });
    host.querySelector('#gather-btn-cancel')?.addEventListener('click', () => {
      void this.cancelGather();
    });
    host.querySelector('#gather-reward-ok')?.addEventListener('click', () => {
      this.rewardPopup = null;
      this.renderOverlay();
    });
    host.querySelector('#garden-visit-close')?.addEventListener('click', () => {
      this.visitModalOpen = false;
      this.renderOverlay();
    });
    host.querySelector('#garden-visit-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.visitModalOpen = false;
        this.renderOverlay();
      }
    });
    host.querySelector('#garden-btn-random')?.addEventListener('click', () => {
      void this.handleRandomVisit();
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
            this.setNotice('ok', 'Sent a Heart!');
          })
          .catch((e) => {
            this.setNotice('err', e instanceof Error ? e.message : 'Heart failed.');
          });
      });
    });
  }
}
