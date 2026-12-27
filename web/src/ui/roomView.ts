import { soundEngine } from '../audio/soundEngine';
import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { fetchAvatarInfo } from '../net/avatarApi';
import {
  allPlacedItems,
  buildRoomSavePayload,
  fetchFriendRoom,
  fetchInteriorInventory,
  fetchMyRoom,
  fetchRandomRoom,
  fetchRoomPresets,
  fetchUsedByFloor,
  isFloorSurface,
  isWallSurface,
  itemRoomLayer,
  loadRoomPreset,
  maxFloorNumber,
  nextRoomDir,
  saveRoomLayout,
  saveRoomPreset,
  type InteriorInventoryItem,
  type RoomLayoutData,
  type RoomPlacedItem,
  type RoomPresetSlot,
} from '../net/roomApi';
import {
  RoomPartyClient,
  type PartyChatMessage,
  type PartyMemberInfo,
} from '../net/roomPartyWs';
import { REL_FRIENDS, fetchFriendsSync, sendHeart, type BuddyEntry } from '../net/socialApi';
import { RoomRenderer, type RoomActorEntity } from '../world/roomRenderer';

export interface RoomControllerDeps {
  cdnHost: () => string;
  onBalanceChanged: () => void;
}

type EditFilter = 'all' | 'wall' | 'floor' | 'furn' | 'decor' | 'presets';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cloneLayout(l: RoomLayoutData): RoomLayoutData {
  return {
    groundLevel: l.groundLevel,
    tileSize: l.tileSize,
    floor: { ...l.floor },
    wall: { ...l.wall },
    floorItem: l.floorItem.map((x) => ({ ...x })),
    wallItem: l.wallItem.map((x) => ({ ...x })),
    item: l.item.map((x) => ({ ...x })),
  };
}

function memberToAppearance(m: PartyMemberInfo): AvatarAppearance {
  return {
    animal: m.gender === 'ANIMAL',
    skin: Number.parseInt(m.skin || '1', 10) || 1,
    items: m.itemCodes.map((code) => ({ code })),
  };
}

export class RoomController {
  private readonly deps: RoomControllerDeps;
  private container: HTMLElement | null = null;
  private renderer: RoomRenderer | null = null;
  private party: RoomPartyClient | null = null;

  private selfAid = '';
  private selfName = '';
  private selfAppearance: AvatarAppearance = { animal: false, skin: 1, items: [] };

  private hostAid = '';
  private hostName = '';
  private currentFloor = 1;
  private maxFloors = 2;

  private savedLayout: RoomLayoutData | null = null;
  private draftLayout: RoomLayoutData | null = null;
  private editMode = false;
  private editFilter: EditFilter = 'all';
  private selectedSeq: string | null = null;
  private inventory: InteriorInventoryItem[] = [];
  private usedOtherFloors = new Set<string>();
  private presets: RoomPresetSlot[] = [];
  private saving = false;

  private partyStatus: 'disconnected' | 'connecting' | 'live' | 'error' = 'disconnected';
  private partyMembers: PartyMemberInfo[] = [];
  private chatLog: PartyChatMessage[] = [];
  private chatDraft = '';

  private visitModalOpen = false;
  private inviteModalOpen = false;
  private friends: BuddyEntry[] = [];
  private friendsLoading = false;
  private actorPopup: RoomActorEntity | null = null;
  private notice: { kind: 'ok' | 'err'; text: string } | null = null;

  constructor(deps: RoomControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string, selfName: string, targetHostAid?: string): void {
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || `Avatar #${selfAid}`;
    const nextHost = targetHostAid || this.hostAid || selfAid;
    this.hostAid = nextHost;

    this.container.innerHTML = `
      <div class="sb-room-root">
        <canvas id="sb-room-canvas" class="sb-room-canvas"></canvas>
        <div id="sb-room-overlay" class="sb-room-overlay"></div>
      </div>
    `;

    const canvas = this.container.querySelector<HTMLCanvasElement>('#sb-room-canvas');
    if (canvas) {
      this.renderer?.destroy();
      this.renderer = new RoomRenderer(canvas, {
        onSelectPlaced: (item) => {
          this.selectedSeq = item?.seq ?? null;
          this.renderOverlay();
        },
        onMovePlaced: (seq, tx, ty) => {
          this.movePlacedItem(seq, tx, ty);
        },
        onLocalWalk: (move) => {
          this.party?.sendMove(move);
        },
        onActorTap: (actor) => {
          this.actorPopup = actor;
          this.renderOverlay();
        },
      });
      this.renderer.setCdnHost(this.deps.cdnHost());
    }

    this.renderOverlay();
    void this.loadSelfAndRoom(nextHost, this.currentFloor);
  }

  unmount(): void {
    this.leaveParty();
    this.renderer?.destroy();
    this.renderer = null;
    this.container = null;
  }

  reset(): void {
    this.unmount();
    this.selfAid = '';
    this.hostAid = '';
    this.hostName = '';
    this.savedLayout = null;
    this.draftLayout = null;
    this.editMode = false;
    this.selectedSeq = null;
    this.partyMembers = [];
    this.chatLog = [];
    this.notice = null;
  }

  private isOwner(): boolean {
    return !this.hostAid || this.hostAid === this.selfAid;
  }

  private setNotice(kind: 'ok' | 'err', text: string): void {
    this.notice = { kind, text };
    this.renderOverlay();
  }

  private async loadSelfAndRoom(hostAid: string, floor: number): Promise<void> {
    try {
      const av = await fetchAvatarInfo(this.selfAid);
      this.selfName = av.name || this.selfName;
      this.selfAppearance = {
        animal: av.gender === 'ANIMAL',
        skin: Number.parseInt(av.skin || '1', 10) || 1,
        items: av.items.map((it) => ({ code: it.cd, dyes: it.colorAndTransparencies })),
      };
    } catch {
      // Keep basic rig
    }
    await this.loadRoom(hostAid, floor);
  }

  private async loadRoom(hostAid: string, floor: number): Promise<void> {
    this.notice = null;
    this.editMode = false;
    this.selectedSeq = null;
    this.actorPopup = null;
    try {
      const res =
        hostAid === this.selfAid
          ? await fetchMyRoom(floor)
          : await fetchFriendRoom(hostAid, floor);
      this.hostAid = hostAid;
      this.hostName = hostAid === this.selfAid ? this.selfName : res.name || `Avatar #${hostAid}`;
      this.currentFloor = floor;
      this.maxFloors = maxFloorNumber(res.ownMaxGroundLevel);
      this.savedLayout = cloneLayout(res.roomInfo);
      this.draftLayout = cloneLayout(res.roomInfo);

      soundEngine.setSceneBgm(this.isOwner() ? 'myroom' : 'friendroom');
      this.renderer?.setEditMode(false, null);
      this.renderer?.setLayout(this.draftLayout, true);
      this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance);
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Unable to load room.');
    }
  }

  // ---------------------------------------------------------------------------
  // Room Editing
  // ---------------------------------------------------------------------------

  private async enterEditMode(): Promise<void> {
    if (!this.isOwner() || !this.savedLayout) return;
    if (this.partyStatus === 'live') {
      this.leaveParty();
    }
    this.editMode = true;
    this.selectedSeq = null;
    this.draftLayout = cloneLayout(this.savedLayout);
    this.renderer?.setEditMode(true, null);
    this.renderer?.setLayout(this.draftLayout);
    this.notice = null;
    this.renderOverlay();

    try {
      const [inven, usedFloors, presetData] = await Promise.all([
        fetchInteriorInventory(),
        fetchUsedByFloor(),
        fetchRoomPresets().catch(() => ({ availableSlotCount: 9, slots: [] })),
      ]);
      this.inventory = inven;
      this.usedOtherFloors.clear();
      usedFloors.forEach((seqs, idx) => {
        if (idx + 1 !== this.currentFloor) {
          for (const s of seqs) this.usedOtherFloors.add(String(s));
        }
      });
      this.presets = presetData.slots;
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Failed to load interior inventory.');
    }
  }

  private exitEditMode(discard: boolean): void {
    if (discard && this.savedLayout) {
      this.draftLayout = cloneLayout(this.savedLayout);
      this.renderer?.setLayout(this.draftLayout);
    }
    this.editMode = false;
    this.selectedSeq = null;
    this.renderer?.setEditMode(false, null);
    this.renderOverlay();
  }

  private findPlaced(seq: string): RoomPlacedItem | null {
    if (!this.draftLayout) return null;
    return allPlacedItems(this.draftLayout).find((p) => p.seq === seq) ?? null;
  }

  private movePlacedItem(seq: string, tx: number, ty: number): void {
    const p = this.findPlaced(seq);
    if (!p || !this.draftLayout) return;
    if (p.layer === 'wall') {
      // Snap wall items neatly onto either left wall (y=0) or right wall (x=0)
      if (tx <= ty) {
        p.x = 0;
        p.y = ty;
        p.direction = 'FR';
      } else {
        p.x = tx;
        p.y = 0;
        p.direction = 'FL';
      }
    } else {
      p.x = tx;
      p.y = ty;
    }
    this.renderer?.setLayout(this.draftLayout);
    this.renderOverlay();
  }

  private rotateSelected(): void {
    if (!this.selectedSeq || !this.draftLayout) return;
    const p = this.findPlaced(this.selectedSeq);
    if (!p) return;
    p.direction = nextRoomDir(p.direction);
    this.renderer?.setLayout(this.draftLayout);
    this.renderOverlay();
  }

  private storeSelected(): void {
    if (!this.selectedSeq || !this.draftLayout) return;
    const seq = this.selectedSeq;
    const p = this.findPlaced(seq);
    if (!p) return;
    // Floor 1 native rule: keep at least one Door (DO) and one Diary (AB) so native clients can load/save cleanly.
    if (this.currentFloor === 1) {
      const cat = p.cd.slice(2, 4);
      const sameCat = allPlacedItems(this.draftLayout).filter((x) => x.cd.slice(2, 4) === cat);
      if ((cat === 'DO' || cat === 'AB') && sameCat.length <= 1) {
        this.setNotice('err', 'Floor 1 must keep at least one Door and one Diary (you can move or swap them).');
        return;
      }
    }
    this.draftLayout.floorItem = this.draftLayout.floorItem.filter((x) => x.seq !== seq);
    this.draftLayout.wallItem = this.draftLayout.wallItem.filter((x) => x.seq !== seq);
    this.draftLayout.item = this.draftLayout.item.filter((x) => x.seq !== seq);
    this.selectedSeq = null;
    this.renderer?.setEditMode(true, null);
    this.renderer?.setLayout(this.draftLayout);
    soundEngine.playSfx('delete');
    this.renderOverlay();
  }

  private placeInventoryItem(it: InteriorInventoryItem): void {
    if (!this.draftLayout) return;
    if (this.usedOtherFloors.has(it.seq)) {
      this.setNotice('err', 'This item is already placed on another floor.');
      return;
    }
    if (isWallSurface(it.cd)) {
      this.draftLayout.wall = { seq: it.seq, cd: it.cd, type: 'wallTile' };
      this.renderer?.setLayout(this.draftLayout);
      this.setNotice('ok', `Applied wallpaper ${it.cd}.`);
      return;
    }
    if (isFloorSurface(it.cd)) {
      this.draftLayout.floor = { seq: it.seq, cd: it.cd, type: 'floorTile' };
      this.renderer?.setLayout(this.draftLayout);
      this.setNotice('ok', `Applied flooring ${it.cd}.`);
      return;
    }
    const existing = this.findPlaced(it.seq);
    if (existing) {
      this.selectedSeq = existing.seq;
      this.renderer?.setEditMode(true, existing.seq);
      this.renderOverlay();
      return;
    }

    const layer = itemRoomLayer(it.cd);
    const n = this.draftLayout.tileSize;
    const occupied = new Set(allPlacedItems(this.draftLayout).map((p) => `${p.x},${p.y}`));
    let px = Math.floor(n / 2);
    let py = Math.floor(n / 2);
    if (layer === 'wall') {
      px = 3;
      py = 0;
    } else {
      for (let r = 0; r < n; r++) {
        let placed = false;
        for (let dx = -r; dx <= r && !placed; dx++) {
          for (let dy = -r; dy <= r && !placed; dy++) {
            const cx = Math.max(1, Math.min(n - 2, Math.floor(n / 2) + dx));
            const cy = Math.max(1, Math.min(n - 2, Math.floor(n / 2) + dy));
            if (!occupied.has(`${cx},${cy}`)) {
              px = cx;
              py = cy;
              placed = true;
            }
          }
        }
        if (placed) break;
      }
    }

    const row: RoomPlacedItem = {
      seq: it.seq,
      cd: it.cd,
      direction: layer === 'wall' ? 'FL' : 'FR',
      x: px,
      y: py,
      z: layer === 'wall' ? 3 : 0,
      layer,
    };
    if (layer === 'floor') this.draftLayout.floorItem.push(row);
    else if (layer === 'wall') this.draftLayout.wallItem.push(row);
    else this.draftLayout.item.push(row);

    this.selectedSeq = row.seq;
    this.renderer?.setEditMode(true, row.seq);
    this.renderer?.setLayout(this.draftLayout);
    this.renderOverlay();
  }

  private async handleSaveRoom(): Promise<void> {
    if (!this.savedLayout || !this.draftLayout || this.saving) return;
    this.saving = true;
    this.notice = null;
    this.renderOverlay();
    try {
      const payload = buildRoomSavePayload(this.savedLayout, this.draftLayout);
      const ok = await saveRoomLayout(payload);
      if (!ok) {
        this.setNotice('err', 'Cherry rejected the room save (check Door/Diary or duplicate items).');
        return;
      }
      soundEngine.playSfx('save');
      this.savedLayout = cloneLayout(this.draftLayout);
      this.editMode = false;
      this.selectedSeq = null;
      this.renderer?.setEditMode(false, null);
      this.setNotice('ok', `Saved ${this.currentFloor}F layout!`);
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Save room failed.');
    } finally {
      this.saving = false;
      this.renderOverlay();
    }
  }

  private async handleSavePreset(slot: number): Promise<void> {
    if (!this.draftLayout) return;
    try {
      const ok = await saveRoomPreset(slot, this.draftLayout);
      if (ok) {
        soundEngine.playSfx('save');
        const list = await fetchRoomPresets();
        this.presets = list.slots;
        this.setNotice('ok', `Saved room to Preset #${slot}!`);
      } else {
        this.setNotice('err', `Could not save Preset #${slot}.`);
      }
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Preset save failed.');
    }
  }

  private async handleLoadPreset(slot: number): Promise<void> {
    if (!this.draftLayout) return;
    try {
      const loaded = await loadRoomPreset(slot, this.draftLayout.groundLevel);
      this.draftLayout = loaded;
      this.selectedSeq = null;
      this.renderer?.setEditMode(true, null);
      this.renderer?.setLayout(loaded);
      this.setNotice('ok', `Loaded Preset #${slot} — click Save Room to apply.`);
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Preset load failed.');
    }
  }

  // ---------------------------------------------------------------------------
  // Live Room Party (Agent 4)
  // ---------------------------------------------------------------------------

  private startOrJoinParty(): void {
    if (this.editMode) {
      this.exitEditMode(true);
    }
    this.notice = null;
    this.chatLog = [];

    if (!this.party) {
      this.party = new RoomPartyClient({
        onStatus: (st, detail) => {
          this.partyStatus = st;
          if (st === 'error' && detail) this.setNotice('err', detail);
          this.renderOverlay();
        },
        onEnter: (_host, maxF, floor) => {
          this.maxFloors = maxF;
          this.currentFloor = floor;
          this.renderOverlay();
        },
        onEnterRefused: (reason) => {
          this.leaveParty();
          this.setNotice('err', reason);
        },
        onFloorRoster: (members, pets, floor) => {
          this.currentFloor = floor;
          this.partyMembers = members;
          this.renderer?.syncPartyRoster(
            members.map((m) => ({
              aid: m.aid,
              name: m.name,
              appearance: memberToAppearance(m),
              move: m.move,
            })),
            pets,
          );
          this.renderOverlay();
        },
        onFloorAdd: (member, pets) => {
          if (!this.partyMembers.some((x) => x.aid === member.aid)) {
            this.partyMembers.push(member);
          }
          this.renderer?.upsertPartyMember(
            {
              aid: member.aid,
              name: member.name,
              appearance: memberToAppearance(member),
              move: member.move,
            },
            pets,
          );
          this.setNotice('ok', `${member.name} joined the Room Party!`);
        },
        onFloorDel: (aid) => {
          this.partyMembers = this.partyMembers.filter((m) => m.aid !== aid);
          this.renderer?.removePartyMember(aid);
          this.renderOverlay();
        },
        onRoomEnded: (reason) => {
          this.leaveParty();
          this.setNotice('ok', reason);
        },
        onMemberMove: (aid, move) => {
          this.renderer?.moveRemoteMember(aid, move);
        },
        onChat: (msg) => {
          soundEngine.playSfx('chat');
          this.chatLog = [...this.chatLog.slice(-40), msg];
          this.renderer?.showChatBubble(msg.aid, msg.text);
        },
        onAction: (aid, actType) => {
          this.renderer?.showActionEmote(aid, actType);
        },
        onInvitePush: (hostAid) => {
          soundEngine.playSfx('push');
          this.setNotice('ok', `Avatar #${hostAid} invited you to their Room Party!`);
        },
        onInviteResult: (okAids) => {
          if (okAids.length > 0) {
            this.setNotice('ok', `Room Party invitation sent!`);
          } else {
            this.setNotice('err', 'Could not invite that player (must be friends).');
          }
        },
        onBow: (srcAid, dstAid) => {
          this.renderer?.showActionEmote(srcAid, 13, 'Bow!');
          if (dstAid === this.selfAid) {
            this.setNotice('ok', `Avatar #${srcAid} bowed to you!`);
          }
        },
      });
    }

    this.party.connectAndEnter(this.hostAid || this.selfAid, this.currentFloor);
    this.renderOverlay();
  }

  private leaveParty(): void {
    this.party?.disconnect(true);
    this.party = null;
    this.partyStatus = 'disconnected';
    this.partyMembers = [];
    this.renderer?.clearRemoteMembers();
    this.renderOverlay();
  }

  private handleEndParty(): void {
    this.party?.endParty();
    this.leaveParty();
    this.setNotice('ok', 'Room Party ended.');
  }

  private async switchFloor(floor: number): Promise<void> {
    if (floor === this.currentFloor) return;
    if (this.editMode) {
      this.setNotice('err', 'Save or cancel your edits before switching floors.');
      return;
    }
    const wasLive = this.partyStatus === 'live';
    await this.loadRoom(this.hostAid || this.selfAid, floor);
    if (wasLive && this.party?.isLive()) {
      this.party.switchFloor(floor);
    }
  }

  private async openFriendsModal(kind: 'visit' | 'invite'): Promise<void> {
    this.visitModalOpen = kind === 'visit';
    this.inviteModalOpen = kind === 'invite';
    this.friendsLoading = true;
    this.renderOverlay();
    try {
      const data = await fetchFriendsSync();
      this.friends = data.buddyList.filter((b) => b.status === REL_FRIENDS);
    } catch {
      this.friends = [];
    } finally {
      this.friendsLoading = false;
      this.renderOverlay();
    }
  }

  private async handleRandomRoom(): Promise<void> {
    this.visitModalOpen = false;
    this.leaveParty();
    try {
      const res = await fetchRandomRoom();
      if (!res.hostAvatarId) {
        this.setNotice('err', 'No other open room found right now.');
        return;
      }
      soundEngine.playSfx('visit');
      this.hostAid = res.hostAvatarId;
      this.hostName = res.name || `Avatar #${res.hostAvatarId}`;
      this.currentFloor = 1;
      this.maxFloors = maxFloorNumber(res.ownMaxGroundLevel);
      this.savedLayout = cloneLayout(res.roomInfo);
      this.draftLayout = cloneLayout(res.roomInfo);
      soundEngine.setSceneBgm('friendroom');
      this.renderer?.setLayout(this.draftLayout, true);
      this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance);
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', err instanceof Error ? err.message : 'Random room failed.');
    }
  }

  private renderEditDrawer(): string {
    if (!this.editMode || !this.draftLayout) return '';
    const placedSeqs = new Set(allPlacedItems(this.draftLayout).map((p) => p.seq));
    const selected = this.selectedSeq ? this.findPlaced(this.selectedSeq) : null;

    const filtered = this.inventory.filter((it) => {
      if (this.editFilter === 'wall') return isWallSurface(it.cd);
      if (this.editFilter === 'floor') return isFloorSurface(it.cd);
      if (this.editFilter === 'decor') return itemRoomLayer(it.cd) === 'wall' || itemRoomLayer(it.cd) === 'floor';
      if (this.editFilter === 'furn') return !isWallSurface(it.cd) && !isFloorSurface(it.cd) && itemRoomLayer(it.cd) === 'item';
      return true;
    });

    const presetHtml = Array.from({ length: 9 }, (_, i) => {
      const n = i + 1;
      const filled = this.presets.find((s) => s.presetSeq === n);
      return `
        <div class="sb-visit-row">
          <span><strong>Preset #${n}</strong> <small>${filled ? `${filled.tileSize}×${filled.tileSize}` : 'Empty'}</small></span>
          <div class="sb-friend-actions">
            ${filled ? `<button class="lp-btn lp-btn-blue lp-btn-xs" type="button" data-preset-load="${n}">Load</button>` : ''}
            <button class="lp-btn lp-btn-green lp-btn-xs" type="button" data-preset-save="${n}">Save</button>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="sb-room-editor-drawer">
        ${
          selected
            ? `
          <div class="sb-room-sel-bar">
            <span><strong>${escapeHtml(selected.cd)}</strong> · (${selected.x}, ${selected.y}) · ${selected.direction} · Tap any tile to move</span>
            <div class="sb-friend-actions">
              <button id="room-btn-rotate" class="lp-btn lp-btn-blue lp-btn-xs" type="button">Rotate</button>
              <button id="room-btn-store" class="lp-btn lp-btn-coral lp-btn-xs" type="button">Store</button>
            </div>
          </div>
        `
            : `<div class="sb-room-sel-bar"><span>Tap furniture in the room to move/rotate, or pick an item below to place.</span></div>`
        }
        <div class="sb-room-edit-tabs">
          ${(['all', 'furn', 'decor', 'wall', 'floor', 'presets'] as EditFilter[])
            .map(
              (f) => `
              <button class="sb-subtab" type="button" data-room-filter="${f}" data-active="${this.editFilter === f}">
                ${f === 'all' ? 'All' : f === 'furn' ? 'Furniture' : f === 'decor' ? 'Decor' : f === 'wall' ? 'Walls' : f === 'floor' ? 'Floors' : 'Presets'}
              </button>
            `,
            )
            .join('')}
        </div>
        <div class="sb-room-edit-scroll">
          ${
            this.editFilter === 'presets'
              ? `<div class="sb-visit-list">${presetHtml}</div>`
              : `<div class="sb-room-inv-grid">
                  ${filtered
                    .map((it) => {
                      const active =
                        placedSeqs.has(it.seq) ||
                        this.draftLayout?.floor.seq === it.seq ||
                        this.draftLayout?.wall.seq === it.seq;
                      const otherFloor = this.usedOtherFloors.has(it.seq);
                      return `
                        <button
                          class="sb-room-inv-tile"
                          type="button"
                          data-place-seq="${escapeHtml(it.seq)}"
                          data-active="${active}"
                          ${otherFloor ? 'disabled' : ''}
                          title="${escapeHtml(it.cd)}${otherFloor ? ' (used on another floor)' : ''}"
                        >
                          <span class="sb-room-inv-cat">${escapeHtml(it.cd.slice(2, 4))}</span>
                          <span class="sb-room-inv-cd">${escapeHtml(it.cd)}</span>
                          ${active ? '<span class="sb-room-inv-check">✓</span>' : ''}
                        </button>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </div>
        <div class="sb-room-edit-footer">
          <button id="room-btn-cancel-edit" class="lp-btn lp-btn-white lp-btn-sm" type="button">Cancel</button>
          <button id="room-btn-save" class="lp-btn lp-btn-green lp-btn-sm" type="button" ${this.saving ? 'disabled' : ''}>
            ${this.saving ? 'Saving…' : 'Save Room'}
          </button>
        </div>
      </div>
    `;
  }

  private renderOverlay(): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-room-overlay');
    if (!host) return;
    const owner = this.isOwner();
    const isLive = this.partyStatus === 'live';
    const memberCount = isLive ? Math.max(1, this.partyMembers.length) : 1;

    host.innerHTML = `
      <div class="sb-garden-bar-top">
        <div class="sb-garden-pill">
          <strong>${escapeHtml(owner ? `${this.selfName}'s Room` : `${this.hostName}'s Room`)} · ${this.currentFloor}F</strong>
          <span>${isLive ? `Live Party · ${memberCount} here` : this.editMode ? 'Edit Mode' : `${this.draftLayout?.tileSize ?? 12}×${this.draftLayout?.tileSize ?? 12}`}</span>
        </div>
        <div class="sb-garden-top-actions">
          ${Array.from({ length: this.maxFloors }, (_, idx) => {
            const f = idx + 1;
            return `<button class="lp-btn ${f === this.currentFloor ? 'lp-btn-coral' : 'lp-btn-white'} lp-btn-xs" type="button" data-floor="${f}">${f}F</button>`;
          }).join('')}
          ${
            owner && !this.editMode
              ? `<button id="room-btn-edit" class="lp-btn lp-btn-blue lp-btn-xs" type="button">Edit</button>`
              : ''
          }
          ${
            !this.editMode && !isLive
              ? `<button id="room-btn-party" class="lp-btn lp-btn-green lp-btn-xs" type="button">${owner ? 'Host Party' : 'Join Party'}</button>`
              : ''
          }
          ${
            isLive && owner
              ? `<button id="room-btn-invite" class="lp-btn lp-btn-blue lp-btn-xs" type="button">Invite</button>
                 <button id="room-btn-end-party" class="lp-btn lp-btn-coral lp-btn-xs" type="button">End Party</button>`
              : isLive
                ? `<button id="room-btn-leave-party" class="lp-btn lp-btn-white lp-btn-xs" type="button">Leave</button>`
                : ''
          }
          ${
            !this.editMode
              ? `${!owner ? `<button id="room-btn-mine" class="lp-btn lp-btn-green lp-btn-xs" type="button">My Room</button>` : ''}
                 <button id="room-btn-visit" class="lp-btn lp-btn-white lp-btn-xs" type="button">Visit</button>`
              : ''
          }
        </div>
      </div>

      ${
        this.notice
          ? `<div class="sb-garden-toast" data-kind="${this.notice.kind}">${escapeHtml(this.notice.text)}</div>`
          : ''
      }

      ${this.renderEditDrawer()}

      ${
        isLive && !this.editMode
          ? `
        <div class="sb-party-bar">
          <div class="sb-party-emotes">
            <button class="lp-btn lp-btn-white lp-btn-xs" type="button" data-emote="13">👋 Wave</button>
            <button class="lp-btn lp-btn-white lp-btn-xs" type="button" data-emote="54">😊 Happy</button>
            <button class="lp-btn lp-btn-white lp-btn-xs" type="button" data-emote="105">✨ Sparkle</button>
          </div>
          <form id="party-chat-form" class="sb-party-composer">
            <input
              id="party-chat-input"
              class="sb-input"
              type="text"
              maxlength="120"
              autocomplete="off"
              value="${escapeHtml(this.chatDraft)}"
              placeholder="Say something in the Room Party…"
            />
            <button class="lp-btn lp-btn-green lp-btn-xs" type="submit">Send</button>
          </form>
        </div>
      `
          : ''
      }

      ${
        this.visitModalOpen || this.inviteModalOpen
          ? `
        <div class="sb-modal-backdrop" id="room-friends-backdrop">
          <div class="sb-garden-modal">
            <div class="sb-modal-head-row">
              <h3>${this.inviteModalOpen ? 'Invite Friends to Party' : 'Visit a Room'}</h3>
              <button id="room-friends-close" class="lp-btn lp-btn-white lp-btn-xs" type="button">Close</button>
            </div>
            ${
              this.visitModalOpen
                ? `<div class="sb-btn-row" style="margin-bottom:10px">
                     <button id="room-btn-random" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Random Room</button>
                   </div>`
                : ''
            }
            <div class="sb-visit-list">
              ${
                this.friendsLoading
                  ? `<p class="sb-hint">Loading friends…</p>`
                  : this.friends.length === 0
                    ? `<p class="sb-hint">Add friends in Chat first!</p>`
                    : this.friends
                        .map(
                          (f) => `
                        <div class="sb-visit-row">
                          <span><strong>${escapeHtml(f.avatarName)}</strong> <small>#${escapeHtml(String(f.avatarNo))}</small></span>
                          <button
                            class="lp-btn lp-btn-green lp-btn-xs"
                            type="button"
                            data-friend-action="${this.inviteModalOpen ? 'invite' : 'visit'}"
                            data-friend-aid="${escapeHtml(String(f.avatarNo))}"
                          >
                            ${this.inviteModalOpen ? 'Invite' : 'Visit'}
                          </button>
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
        this.actorPopup
          ? `
        <div class="sb-modal-backdrop" id="room-actor-backdrop">
          <div class="sb-garden-modal">
            <h3>${escapeHtml(this.actorPopup.name)}</h3>
            <p class="sb-garden-modal-sub">Avatar #${escapeHtml(this.actorPopup.aid)}</p>
            <div class="sb-btn-row">
              <button id="room-actor-bow" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Bow</button>
              <button id="room-actor-heart" class="lp-btn lp-btn-coral lp-btn-sm" type="button">♥ Heart</button>
              <button id="room-actor-close" class="lp-btn lp-btn-white lp-btn-sm" type="button">Close</button>
            </div>
          </div>
        </div>
      `
          : ''
      }
    `;

    host.querySelectorAll<HTMLButtonElement>('[data-floor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = Number(btn.dataset.floor);
        if (f) void this.switchFloor(f);
      });
    });

    host.querySelector('#room-btn-edit')?.addEventListener('click', () => {
      void this.enterEditMode();
    });
    host.querySelector('#room-btn-party')?.addEventListener('click', () => {
      this.startOrJoinParty();
    });
    host.querySelector('#room-btn-invite')?.addEventListener('click', () => {
      void this.openFriendsModal('invite');
    });
    host.querySelector('#room-btn-end-party')?.addEventListener('click', () => {
      this.handleEndParty();
    });
    host.querySelector('#room-btn-leave-party')?.addEventListener('click', () => {
      this.leaveParty();
    });
    host.querySelector('#room-btn-mine')?.addEventListener('click', () => {
      this.leaveParty();
      void this.loadRoom(this.selfAid, 1);
    });
    host.querySelector('#room-btn-visit')?.addEventListener('click', () => {
      void this.openFriendsModal('visit');
    });

    // Editor buttons
    host.querySelector('#room-btn-rotate')?.addEventListener('click', () => {
      this.rotateSelected();
    });
    host.querySelector('#room-btn-store')?.addEventListener('click', () => {
      this.storeSelected();
    });
    host.querySelector('#room-btn-cancel-edit')?.addEventListener('click', () => {
      this.exitEditMode(true);
    });
    host.querySelector('#room-btn-save')?.addEventListener('click', () => {
      void this.handleSaveRoom();
    });

    host.querySelectorAll<HTMLButtonElement>('[data-room-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.editFilter = (btn.dataset.roomFilter as EditFilter) || 'all';
        this.renderOverlay();
      });
    });

    host.querySelectorAll<HTMLButtonElement>('[data-place-seq]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const seq = btn.dataset.placeSeq;
        const found = this.inventory.find((x) => x.seq === seq);
        if (found) this.placeInventoryItem(found);
      });
    });

    host.querySelectorAll<HTMLButtonElement>('[data-preset-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = Number(btn.dataset.presetSave);
        if (n) void this.handleSavePreset(n);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-preset-load]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = Number(btn.dataset.presetLoad);
        if (n) void this.handleLoadPreset(n);
      });
    });

    // Party chat & emotes
    host.querySelectorAll<HTMLButtonElement>('[data-emote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = Number(btn.dataset.emote);
        if (act) {
          this.party?.sendAction(act);
          this.renderer?.showActionEmote(this.selfAid, act);
        }
      });
    });

    const chatInput = host.querySelector<HTMLInputElement>('#party-chat-input');
    chatInput?.addEventListener('input', () => {
      this.chatDraft = chatInput.value;
    });
    host.querySelector<HTMLFormElement>('#party-chat-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const txt = this.chatDraft.trim();
      if (txt && this.party?.sendChat(txt)) {
        this.chatDraft = '';
        this.renderOverlay();
        host.querySelector<HTMLInputElement>('#party-chat-input')?.focus();
      }
    });

    // Visit / Invite modal
    host.querySelector('#room-friends-close')?.addEventListener('click', () => {
      this.visitModalOpen = false;
      this.inviteModalOpen = false;
      this.renderOverlay();
    });
    host.querySelector('#room-friends-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.visitModalOpen = false;
        this.inviteModalOpen = false;
        this.renderOverlay();
      }
    });
    host.querySelector('#room-btn-random')?.addEventListener('click', () => {
      void this.handleRandomRoom();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-friend-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.friendAction;
        const aid = btn.dataset.friendAid;
        if (!aid) return;
        if (action === 'invite') {
          this.party?.inviteFriends([aid]);
          this.inviteModalOpen = false;
          this.renderOverlay();
        } else {
          this.visitModalOpen = false;
          this.leaveParty();
          soundEngine.playSfx('visit');
          void this.loadRoom(aid, 1);
        }
      });
    });

    // Actor popup
    host.querySelector('#room-actor-close')?.addEventListener('click', () => {
      this.actorPopup = null;
      this.renderOverlay();
    });
    host.querySelector('#room-actor-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.actorPopup = null;
        this.renderOverlay();
      }
    });
    host.querySelector('#room-actor-bow')?.addEventListener('click', () => {
      if (this.actorPopup) {
        this.party?.sendBow(this.actorPopup.aid);
        this.actorPopup = null;
        this.renderOverlay();
      }
    });
    host.querySelector('#room-actor-heart')?.addEventListener('click', () => {
      const target = this.actorPopup;
      if (!target) return;
      this.actorPopup = null;
      void sendHeart(target.aid)
        .then(() => {
          soundEngine.playSfx('heart');
          this.deps.onBalanceChanged();
          this.setNotice('ok', `Sent a Heart to ${target.name}!`);
        })
        .catch((err) => {
          this.setNotice('err', err instanceof Error ? err.message : 'Heart failed.');
        });
    });
  }
}
