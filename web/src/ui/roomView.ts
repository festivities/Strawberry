import { roomReport } from '../net/safety';
import { callPet, mainPet, roomPets, touchPet, type RoomPet } from '../net/gameApi';
import { reportAvatar } from './report';
import { soundEngine } from '../audio/soundEngine';
import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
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
import { REL_FRIENDS, fetchFriendsSync, fetchProfile, sendHeart, type BuddyEntry } from '../net/socialApi';
import { itemAssetBasePath } from '../avatar/itemcode';
import { resolveAssetUrl } from '../net/urls';
import { ChatBar } from './chatBar';
import { NOT_MAIN_PET, NO_EMOTE_RIDING, art, ask, askToDismount, backButton, badge, errorText, esc, icon, keepFocus, tell } from './dom';
import { petAdopted, petInfo, petWaiting } from './petPopups';
import { transition } from './transition';
import type { IsoActor } from '../world/isoView';
import { RoomRenderer } from '../world/roomRenderer';

export interface RoomControllerDeps {
  /** Out by the door, into the Garden of the room's owner. */
  onGarden: (aid: string, name: string) => void;
  /** Back button on phones returns to the player's own Garden. */
  onBack: () => void;
  onQuest: () => void;
  onProfile: (aid: string) => void;
  questBadge: () => boolean;
  onStudio: (mode: 'closet' | 'fashion' | 'faceshop') => void;
  onScreen: (kind: 'petbook' | 'petshop' | 'interior' | 'gacha') => void;
  /** The connection fell; the shell enters again. */
  onLost: () => void;
  cdnHost: () => string;
  onBalanceChanged: () => void;
}

type EditFilter = 'all' | 'wall' | 'floor' | 'furn' | 'decor' | 'presets';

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
    skin: skinNumber(m.skin),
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
  private selfAppearance: AvatarAppearance = { animal: false, skin: 0, items: [] };

  private hostAid = '';
  private hostName = '';
  private currentFloor = 1;
  private maxFloors = 2;

  private savedLayout: RoomLayoutData | null = null;
  private draftLayout: RoomLayoutData | null = null;
  private editMode = false;
  private editDrawerOpen = true;
  private editFilter: EditFilter = 'all';
  private selectedSeq: string | null = null;
  private inventory: InteriorInventoryItem[] = [];
  private usedOtherFloors = new Set<string>();
  private presets: RoomPresetSlot[] = [];
  private saving = false;

  /** The party fell with the connection: go back in with the room. */
  private rejoin = false;
  private partyStatus: 'disconnected' | 'connecting' | 'live' | 'error' = 'disconnected';
  private partyMembers: PartyMemberInfo[] = [];
  private chatLog: PartyChatMessage[] = [];
  private chat: ChatBar | null = null;

  private visitModalOpen = false;
  private inviteModalOpen = false;
  private phoneMenuOpen = false;
  private partyMenuOpen = false;
  private friends: BuddyEntry[] = [];
  private friendsLoading = false;
  private arrived = false;
  private actorPopup: IsoActor | null = null;
  /** Whom the player has greeted at a party, until the page is closed. */
  private readonly greeted = new Set<string>();
  /** Buttons waiting for the server. */
  private readonly waiting = new Set<string>();
  /** The owner of this room, if they can be given a heart. */
  private heartFor = '';
  private notice: { kind: 'ok' | 'err'; text: string } | null = null;

  constructor(deps: RoomControllerDeps) {
    this.deps = deps;
  }

  mount(container: HTMLElement, selfAid: string, selfName: string, targetHostAid?: string): void {
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || 'Avatar';
    const nextHost = targetHostAid || this.hostAid || selfAid;
    this.hostAid = nextHost;

    this.container.innerHTML = `
      <div class="sb-room-root">
        <canvas id="sb-room-canvas" class="sb-room-canvas"></canvas>
        <div id="sb-room-overlay" class="sb-room-overlay"></div>
      </div>
    `;
    this.chat = new ChatBar({
      max: 120,
      cdn: this.deps.cdnHost(),
      send: (text) => this.party?.sendChat(text) ?? false,
      emote: (action) => {
        if (this.renderer?.riding) return void tell(NO_EMOTE_RIDING);
        this.party?.sendAction(action);
        this.renderer?.playAction(this.selfAid, action);
      },
    });
    this.container.firstElementChild!.append(this.chat.root);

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
        onButton: (aid, kind) => (kind === 'hi' ? this.greet(aid) : void this.giveHeart(aid, this.hostName)),
        onDoor: () => this.deps.onGarden(this.hostAid || this.selfAid, this.hostName),
        onLocalWalk: (move) => {
          this.party?.sendMove(move);
        },
        onPetWalk: (move) => this.party?.sendPetMove(move),
        onPetPose: (id, clip, dir) => this.party?.sendPetPose(id, clip, dir),
        onRide: (petId, on) => this.party?.sendPetRide(petId, on),
        onPetTap: (petId) => void petInfo(petId, { cdn: this.deps.cdnHost(), own: false, inRoom: true }),
        onPetTouch: (pet, heart) => void this.touchPet(pet, heart),
        onPetCall: (pet) => void this.callPet(pet),
        onRideBlocked: (petId) => void askToDismount().then((yes) => yes && this.party?.sendPetRide(petId, false)),
        onActorTap: (actor) => {
          if (this.partyStatus !== 'live') return this.deps.onProfile(actor.aid);
          this.actorPopup = actor;
          this.renderOverlay();
        },
      });
      this.renderer.setCdnHost(this.deps.cdnHost());
    }

    this.renderOverlay();
    const rejoin = this.rejoin && nextHost === this.hostAid;
    this.rejoin = false;
    void this.loadSelfAndRoom(nextHost, this.currentFloor).then(() => rejoin && this.container && this.startOrJoinParty());
  }

  unmount(): void {
    delete document.body.dataset.roomMode;
    this.phoneMenuOpen = false;
    this.partyMenuOpen = false;
    this.rejoin = false;
    this.leaveParty();
    this.renderer?.destroy();
    this.renderer = null;
    this.container = null;
  }

  updateBadges(): void {
    const dot = this.container?.querySelector<HTMLElement>('#room-btn-quest [data-dot="quest"]');
    if (dot) dot.hidden = !this.deps.questBadge();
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

  /** Whether the scene can be shown: everything loaded, or not coming. */
  get ready(): boolean {
    return this.arrived && (this.renderer?.settled ?? true);
  }

  private async loadSelfAndRoom(hostAid: string, floor: number): Promise<void> {
    this.arrived = false;
    try {
      const av = await fetchAvatarInfo(this.selfAid);
      this.selfName = av.name || this.selfName;
      this.selfAppearance = {
        animal: av.gender === 'ANIMAL',
        skin: skinNumber(av.skin),
        items: av.items.map((it) => ({ code: it.cd, dyes: it.colorAndTransparencies })),
      };
      transition.setAvatar(this.selfAppearance);
    } catch {
      // Keep basic rig
    }
    await this.loadRoom(hostAid, floor);
    this.arrived = true;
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
      this.hostName = hostAid === this.selfAid ? this.selfName : res.name || 'Avatar';
      void this.loadHeart(hostAid);
      this.currentFloor = floor;
      this.maxFloors = maxFloorNumber(res.ownMaxGroundLevel);
      this.savedLayout = cloneLayout(res.roomInfo);
      this.draftLayout = cloneLayout(res.roomInfo);

      soundEngine.setSceneBgm(this.isOwner() ? 'myroom' : 'friendroom');
      this.renderer?.setEditMode(false, null);
      this.renderer?.setLayout(this.draftLayout, true);
      this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance, hostAid !== this.selfAid);
      this.renderOverlay();
      void this.loadPets();
    } catch (err) {
      this.setNotice('err', errorText(err));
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
    this.phoneMenuOpen = false;
    this.partyMenuOpen = false;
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
      this.setNotice('err', errorText(err));
    }
  }

  private async leaveEditor(): Promise<void> {
    const changed = JSON.stringify(this.draftLayout) !== JSON.stringify(this.savedLayout);
    if (!changed || (await ask('Changes have not been saved. Continue?'))) this.exitEditMode(true);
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
        this.setNotice('err', cat === 'DO' ? 'Please place at least 1 door in the room.' : 'Please place at least 1 diary in the room.');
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
      this.setNotice('err', 'In Use');
      return;
    }
    if (isWallSurface(it.cd)) {
      this.draftLayout.wall = { seq: it.seq, cd: it.cd, type: 'wallTile' };
      this.renderer?.setLayout(this.draftLayout);
      this.renderOverlay();
      return;
    }
    if (isFloorSurface(it.cd)) {
      this.draftLayout.floor = { seq: it.seq, cd: it.cd, type: 'floorTile' };
      this.renderer?.setLayout(this.draftLayout);
      this.renderOverlay();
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
        this.setNotice('err', 'Please place at least 1 door and 1 diary in the room.');
        return;
      }
      soundEngine.playSfx('save');
      this.savedLayout = cloneLayout(this.draftLayout);
      this.editMode = false;
      this.selectedSeq = null;
      this.renderer?.setEditMode(false, null);
      this.setNotice('ok', 'Room Decorated!');
    } catch (err) {
      this.setNotice('err', errorText(err));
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
        this.setNotice('ok', 'Current room setup saved.');
      } else {
        this.setNotice('err', 'An error has occurred. Please try again.');
      }
    } catch (err) {
      this.setNotice('err', errorText(err));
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
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  // ---------------------------------------------------------------------------
  // Live Room Party (Agent 4)
  // ---------------------------------------------------------------------------

  private startOrJoinParty(): void {
    if (this.editMode) {
      this.exitEditMode(true);
    }
    this.phoneMenuOpen = false;
    this.partyMenuOpen = false;
    this.notice = null;
    this.chatLog = [];

    if (!this.party) {
      this.party = new RoomPartyClient({
        onStatus: (st, detail) => {
          if (st === 'disconnected' && this.partyStatus === 'live') this.rejoin = true;
          this.partyStatus = st;
          if (st === 'error' && detail) this.setNotice('err', detail);
          if (st === 'disconnected') this.deps.onLost();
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
              badgeIcon: m.badgeIcon,
              appearance: memberToAppearance(m),
              move: m.move,
            })),
            pets,
          );
          this.updateButtons();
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
              badgeIcon: member.badgeIcon,
              appearance: memberToAppearance(member),
              move: member.move,
            },
            pets,
          );
          this.updateButtons();
          this.setNotice('ok', `${member.name} arrived at the party.`);
        },
        onFloorDel: (aid) => {
          this.partyMembers = this.partyMembers.filter((m) => m.aid !== aid);
          this.updateButtons();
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
          this.chatLog = [...this.chatLog.slice(-60), msg];
          this.chat?.lines(this.chatLog.map((m) => ({ text: m.text, name: m.aid === this.selfAid ? this.selfName : (this.partyMembers.find((p) => p.aid === m.aid)?.name ?? 'Avatar') })));
          this.renderer?.say(msg.aid, msg.text);
        },
        onAction: (aid, actType) => {
          this.renderer?.playAction(aid, actType);
        },
        onInvitePush: () => {
          soundEngine.playSfx('push');
          this.setNotice('ok', "You've been invited to a room party.");
        },
        onInviteResult: (okAids) => {
          if (okAids.length > 0) {
            this.setNotice('ok', 'Invited to room party.');
          } else {
            this.setNotice('err', 'You were unable to send the Room Party invitation.');
          }
        },
        onPetMove: (move) => this.renderer?.movePet(move),
        onPetPose: (owner, id, clip, dir) => this.renderer?.posePet(owner, id, clip, dir),
        onPetRide: (ok, owner, petId, on) => {
          if (ok) this.renderer?.ridePet(owner, petId, on);
          else if (owner === this.selfAid) void tell(NOT_MAIN_PET);
        },
        onBow: (srcAid, dstAid) => {
          // Both bow [S] `NaQuestManager::QuestDoneForBow` 0x228c96c.
          for (const aid of [srcAid, dstAid]) this.renderer?.playAction(aid, 210);
          if (srcAid === this.selfAid) this.greeted.add(dstAid);
          this.waiting.delete(dstAid);
          this.updateButtons();
          if (dstAid === this.selfAid) {
            this.setNotice('ok', `${this.partyMembers.find((m) => m.aid === srcAid)?.name ?? 'Avatar'}: Hello!`);
          }
        },
      });
    }

    this.party.connectAndEnter(this.hostAid || this.selfAid, this.currentFloor);
    this.renderOverlay();
  }

  /** The buttons over the avatars [S] `NaRoomPartyManager`: first a greeting for everybody, then the owner's heart. */
  private updateButtons(): void {
    if (!this.renderer) return;
    const buttons = new Map<string, 'hi' | 'heart' | 'wait'>();
    if (this.heartFor && this.heartFor === this.hostAid) buttons.set(this.heartFor, 'heart');
    if (this.partyStatus === 'live') {
      for (const { aid } of this.partyMembers) if (aid !== this.selfAid && !this.greeted.has(aid)) buttons.set(aid, 'hi');
    }
    for (const aid of this.waiting) if (buttons.has(aid)) buttons.set(aid, 'wait');
    this.renderer.buttons = buttons;
  }

  /** Shows the owner, and whether they can be given a heart now; Cherry decides. */
  private async loadHeart(aid: string): Promise<void> {
    this.heartFor = '';
    this.updateButtons();
    this.renderer?.dropHost();
    if (aid === this.selfAid) return;
    const [p] = await Promise.all([fetchProfile(aid).catch(() => null), this.showHost(aid)]);
    if (aid !== this.hostAid || !p?.haveHeart || !p.heartReceivable) return;
    this.heartFor = aid;
    this.updateButtons();
  }

  /** The owner of a room the player visits; at a party they are there themselves, or not. */
  private async showHost(aid: string): Promise<void> {
    if (!aid || aid === this.selfAid) return;
    const av = await fetchAvatarInfo(aid).catch(() => null);
    if (!av || aid !== this.hostAid) return; // at a party the scene itself says no
    this.renderer?.setHost(aid, this.hostName, {
      animal: av.gender === 'ANIMAL',
      skin: skinNumber(av.skin),
      items: av.items.map((it) => ({ code: it.cd, dyes: it.colorAndTransparencies })),
    });
  }

  private async giveHeart(aid: string, name: string): Promise<void> {
    this.waiting.add(aid);
    this.updateButtons();
    try {
      await sendHeart(aid);
      if (this.heartFor === aid) this.heartFor = '';
      soundEngine.playSfx('heart');
      this.renderer?.playAction(this.selfAid, 16);
      this.renderer?.notice('glad');
      this.deps.onBalanceChanged();
      this.setNotice('ok', `You gave ${name} a Heart.`);
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
    this.waiting.delete(aid);
    this.updateButtons();
  }

  private greet(aid: string): void {
    this.party?.sendBow(aid);
    this.waiting.add(aid);
    this.updateButtons();
    setTimeout(() => this.waiting.delete(aid) && this.updateButtons(), 5000); // no answer
  }

  private leaveParty(): void {
    this.party?.disconnect(true);
    this.party = null;
    this.partyStatus = 'disconnected';
    this.partyMembers = [];
    this.renderer?.clearRemoteMembers();
    void this.showHost(this.hostAid);
    this.updateButtons();
    void this.loadPets();
    this.renderOverlay();
  }

  /** Pets that live on this floor. A party shows its guests' pets instead. */
  private async loadPets(): Promise<void> {
    const [aid, floor] = [this.hostAid, this.currentFloor];
    if (!aid) return;
    const [pets, mine] = await Promise.all([roomPets(aid, floor).catch(() => []), mainPet(this.selfAid).catch(() => null)]);
    if (aid === this.hostAid && floor === this.currentFloor && this.partyStatus !== 'live') this.renderer?.setPets(aid, pets, mine);
  }

  private async callPet(pet: RoomPet): Promise<void> {
    try {
      if (pet.defaultCallYn) await callPet(pet.petId);
      else if (await petWaiting(pet.petId, this.deps.cdnHost())) this.deps.onBalanceChanged();
      else return;
      soundEngine.playSfx('visit');
      await this.loadPets();
    } catch (err) {
      this.renderer?.freePet(pet.petId);
      await tell(errorText(err));
    }
  }

  private async touchPet(pet: RoomPet, heart: boolean): Promise<void> {
    const answer = await touchPet(pet.petId, heart).catch(() => null);
    if (!answer) {
      this.renderer?.freePet(pet.petId);
      return void (await tell('Please try again later.'));
    }
    if (heart) {
      soundEngine.playSfx('heart');
      this.renderer?.cheerPet(pet.petId, true);
      this.deps.onBalanceChanged();
      return;
    }
    soundEngine.playClipSound(78);
    const [exp, max, gained] = [Number(answer.exp), Number(answer.maxExp) || 1, Number(answer.gainedExp)];
    const own = Number(answer.levelUp) > 0;
    this.renderer?.cheerPet(pet.petId, false, { from: Math.max(0, exp - gained) / max, to: exp / max, own });
    if (!own) return;
    await new Promise((r) => setTimeout(r, 4200)); // the gauge, then the medal
    await petAdopted(answer, this.deps.cdnHost());
    await this.loadPets();
  }

  private handleEndParty(): void {
    this.party?.endParty();
    this.leaveParty();
    this.setNotice('ok', 'The party in progress has ended.');
  }

  private async switchFloor(floor: number): Promise<void> {
    if (floor === this.currentFloor) return;
    if (this.editMode) {
      this.setNotice('err', 'Changes have not been saved. Continue?');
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
        this.setNotice('err', 'Now all rooms are full, please wait and try again.');
        return;
      }
      soundEngine.playSfx('visit');
      this.hostAid = res.hostAvatarId;
      this.hostName = res.name || 'Avatar';
      this.currentFloor = 1;
      this.maxFloors = maxFloorNumber(res.ownMaxGroundLevel);
      this.savedLayout = cloneLayout(res.roomInfo);
      this.draftLayout = cloneLayout(res.roomInfo);
      soundEngine.setSceneBgm('friendroom');
      this.renderer?.setLayout(this.draftLayout, true);
      this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance);
      this.renderOverlay();
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private renderEditDrawer(): string {
    const artBase = (code: string) => resolveAssetUrl(itemAssetBasePath(code) ?? '', this.deps.cdnHost());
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
          <span><strong>${n}</strong> <small>${filled ? `${filled.tileSize}×${filled.tileSize}` : 'Empty'}</small></span>
          <div class="sb-friend-actions">
            ${filled ? `<button class="lp-btn lp-btn-blue lp-btn-xs" type="button" data-preset-load="${n}">LOAD</button>` : ''}
            <button class="lp-btn lp-btn-green lp-btn-xs" type="button" data-preset-save="${n}">SAVE</button>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="sb-room-editor-drawer${this.editDrawerOpen ? '' : ' is-collapsed'}">
        ${
          selected
            ? `<div class="sb-room-sel-bar">
                 <button id="room-btn-rotate" class="lp-round" type="button" aria-label="Rotate">${art('/ui_assets/UIImage_hd/myroom_edit_deco_rotate.png')}</button>
                 <button id="room-btn-store" class="lp-round" type="button" aria-label="Remove">${art('/ui_assets/UIImage_hd/myroom_edit_deco_delete.png')}</button>
               </div>`
            : ''
        }
        ${
          this.editDrawerOpen
            ? `<div class="sb-room-edit-tabs lp-room-edit-navy">
                 ${(['all', 'furn', 'decor', 'wall', 'floor', 'presets'] as EditFilter[])
                   .map(
                     (f) => `
                     <button class="sb-subtab" type="button" data-room-filter="${f}" data-active="${this.editFilter === f}">
                       ${{ all: 'All', furn: 'Interior', decor: 'Accessories', wall: 'Wallpaper', floor: 'Flooring', presets: 'Quick Picks' }[f]}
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
                                 data-place-seq="${esc(it.seq)}"
                                 data-active="${active}"
                                 ${otherFloor ? 'disabled' : ''}
                                 aria-pressed="${active}"
                                 aria-label="${esc(it.cd)}"
                               >
                                 ${art(`${artBase(it.cd)}/dp.png`, '', `${artBase(it.cd)}/fl_l0_a00.png`)}
                                 ${active || otherFloor ? '<small>In Use</small>' : ''}
                               </button>
                             `;
                           })
                           .join('')}
                       </div>`
                 }
               </div>`
            : ''
        }
        <div class="sb-room-edit-footer lp-room-edit-bar">
          <button id="room-btn-reset-edit" class="lp-closet-icon-btn" type="button" aria-label="Reset"><img src="/ui_assets/UIImage_hd/common_btn_reset.png" alt="" /></button>
          <button id="room-btn-save" class="lp-closet-save" type="button" ${this.saving ? 'disabled' : ''}>
            SAVE
          </button>
          <button id="room-btn-toggle-drawer" class="lp-closet-icon-btn" type="button" aria-label="${this.editDrawerOpen ? 'Hide items' : 'Show items'}">
            <img src="/ui_assets/UIImage_hd/${this.editDrawerOpen ? 'myroom_btn_inventory_close.png' : 'myroom_btn_inventory_open.png'}" alt="" />
          </button>
        </div>
      </div>
    `;
  }

  private renderOverlay(): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-room-overlay');
    if (host) keepFocus(host, () => this.drawOverlay(host));
    if (this.chat) this.chat.root.hidden = this.partyStatus !== 'live' || this.editMode;
  }

  private drawOverlay(host: HTMLElement): void {
    const owner = this.isOwner();
    const isLive = this.partyStatus === 'live';
    const memberCount = isLive ? Math.max(1, this.partyMembers.length) : 1;
    document.body.dataset.roomMode = this.editMode ? 'edit' : isLive ? 'party' : 'view';
    const questDot = this.deps.questBadge();

    const phoneFloorHtml =
      this.maxFloors > 1 && !this.editMode && !isLive
        ? `<div class="lp-room-floors lp-phone-only" aria-label="Floor">
             ${Array.from({ length: this.maxFloors }, (_, idx) => {
               const f = this.maxFloors - idx;
               const on = f === this.currentFloor;
               const pic = f === 1 ? `myroom_btn_icon_1f_${on ? 'on' : 'off'}` : `myroom_btn_icon_2f_${on ? 'on' : 'off'}`;
               return `<button type="button" data-floor="${f}" data-active="${on}" aria-label="${f}F">${art(`/ui_assets/UIImage_hd/${pic}.png`)}<span>${f}F</span></button>`;
             }).join('')}
           </div>`
        : '';

    const phoneMenuBtnHtml =
      !this.editMode && !isLive
        ? `<button id="room-phone-menu-btn" class="lp-room-menu-btn lp-phone-only" type="button" aria-label="Menu" aria-expanded="${this.phoneMenuOpen}">
             ${art('/ui_assets/UIImage_hd/myroom_menu_btnicon_380.png')}
           </button>`
        : '';

    const phoneMenuSheetHtml =
      this.phoneMenuOpen && !this.editMode && !isLive
        ? `<div id="room-phone-menu-bg" class="lp-myroom-sheet-bg lp-phone-only">
             <div class="lp-myroom-sheet" role="dialog" aria-label="Room Menu">
               <div class="lp-myroom-bar">
                 ${
                   owner
                     ? `<button type="button" data-rm-act="closet">${art('/ui_assets/UIImage_hd/myroom_ic_closet.png')}<span>Closet</span></button>
                        <button type="button" data-rm-act="deco">${art('/ui_assets/UIImage_hd/myroom_ic_roomdeco.png')}<span>Room Deco</span></button>
                        <button type="button" data-rm-act="petbook">${art('/ui_assets/UIImage_hd/myroom_ic_petbook.png')}<span>Pet Book</span></button>
                        <button type="button" data-rm-act="party">${art('/ui_assets/UIImage_hd/myroom_ic_roomparty.png')}<span>Room Party</span></button>`
                     : `<button type="button" data-rm-act="owner-garden">${art('/ui_assets/UIImage_hd/myroom_ic_frdgarden.png')}<span>To Garden</span></button>
                        <button type="button" data-rm-act="home">${art('/ui_assets/UIImage_hd/myroom_ic_home.png')}<span>My Garden</span></button>
                        <button type="button" data-rm-act="myroom">${art('/ui_assets/UIImage_hd/myroom_ic_myroom.png')}<span>My Room</span></button>
                        <button type="button" data-rm-act="random">${art('/ui_assets/UIImage_hd/myroom_ic_random.png')}<span>Random Room</span></button>`
                 }
               </div>
               <div class="lp-myroom-shops">
                 <button type="button" data-rm-act="petshop">${art('/ui_assets/UIImage_hd/myroom_ic_petshop.png')}<span>Pets</span></button>
                 <button type="button" data-rm-act="fashion">${art('/ui_assets/UIImage_hd/myroom_ic_fashion.png')}<span>Fashion</span></button>
                 <button type="button" data-rm-act="face">${art('/ui_assets/UIImage_hd/myroom_ic_face.png')}<span>Face</span></button>
                 <button type="button" data-rm-act="interior">${art('/ui_assets/UIImage_hd/myroom_ic_interior.png')}<span>Interior</span></button>
                 <button type="button" data-rm-act="gacha">${art('/ui_assets/UIImage_hd/myroom_ic_gacha.png')}<span>Gacha</span></button>
               </div>
               <button class="lp-myroom-visit" type="button" data-rm-act="visit">VISIT</button>
             </div>
           </div>`
        : '';

    const partyMenuHtml =
      this.partyMenuOpen && isLive && !this.editMode
        ? `<div class="lp-party-menu lp-phone-only">
             ${owner ? '<button type="button" data-party-act="invite">INVITE</button>' : ''}
             ${
               this.maxFloors > 1
                 ? Array.from({ length: this.maxFloors }, (_, idx) => {
                     const f = idx + 1;
                     return `<button type="button" data-floor="${f}" data-active="${f === this.currentFloor}">${f}F</button>`;
                   }).join('')
                 : ''
             }
             <button type="button" data-party-act="visit">VISIT</button>
             ${owner ? '<button type="button" data-party-act="end">End Party</button>' : '<button type="button" data-party-act="leave">Leave</button>'}
           </div>`
        : '';

    host.innerHTML = `
      <div class="sb-garden-bar-top">
        ${backButton('room-btn-back', 'Back', 'lp-phone-only')}
        <div class="lp-title" data-own="${owner && !this.editMode && !isLive}">
          <strong>${esc(this.editMode ? 'EDIT ROOM' : owner ? 'My Room' : `${this.hostName}'s Room`)}</strong>
          ${isLive ? `<span>Room Party · ${memberCount}</span>` : ''}
        </div>
        ${
          !this.editMode
            ? `<div class="lp-room-phone-top lp-phone-only" data-party="${isLive}">
                 <button id="room-btn-quest" class="lp-news" type="button" aria-label="Quest">${art('/ui_assets/UIImage_hd/homenew_topmenu_quest.png')}<i class="lp-notidot" data-dot="quest" ${questDot ? '' : 'hidden'}></i></button>
                 ${
                   isLive
                     ? `<button id="room-btn-party-set" class="lp-party-set" type="button" aria-label="Party Settings" aria-expanded="${this.partyMenuOpen}">${art('/ui_assets/UIImage_hd/roomparty_380_icon_setting.png')}</button>`
                     : ''
                 }
               </div>`
            : ''
        }
        <div class="sb-garden-top-actions lp-desk-only">
          ${
            this.maxFloors > 1 && !this.editMode
              ? Array.from({ length: this.maxFloors }, (_, idx) => {
                  const f = idx + 1;
                  return `<button class="lp-top" type="button" data-floor="${f}" data-active="${f === this.currentFloor}">${f}F</button>`;
                }).join('')
              : ''
          }
          ${owner && !this.editMode ? `<button id="room-btn-edit" class="lp-top" type="button">${icon('myroom_ic_roomdeco')}Room Deco</button>` : ''}
          ${!this.editMode && !isLive ? `<button id="room-btn-party" class="lp-top" type="button">${icon('myroom_ic_roomparty')}Room Party</button>` : ''}
          ${
            isLive && owner
              ? `<button id="room-btn-invite" class="lp-top" type="button">${icon('home_380_icon_add')}INVITE</button>
                 <button id="room-btn-end-party" class="lp-top" type="button">${icon('room_party_end_icon')}End Party</button>`
              : isLive
                ? `<button id="room-btn-leave-party" class="lp-top" type="button">${icon('room_party_end_icon')}Leave</button>`
                : ''
          }
          ${!owner && !this.editMode ? `<button id="room-btn-mine" class="lp-top" type="button">${icon('myroom_ic_myroom')}My Room</button>` : ''}
          ${this.editMode ? '<button id="room-btn-exit-edit" class="lp-top" type="button">CANCEL</button>' : `<button id="room-btn-visit" class="lp-top" type="button">${icon('myroom_ic_random')}VISIT</button>`}
        </div>
      </div>

      ${partyMenuHtml}
      ${phoneFloorHtml}
      ${phoneMenuBtnHtml}
      ${phoneMenuSheetHtml}

      ${
        this.notice
          ? `<div class="sb-garden-toast" data-kind="${this.notice.kind}">${esc(this.notice.text)}</div>`
          : ''
      }

      ${this.renderEditDrawer()}

      ${
        this.visitModalOpen || this.inviteModalOpen
          ? `
        <div class="sb-modal-backdrop" id="room-friends-backdrop">
          <div class="sb-garden-modal">
            <div class="sb-modal-head-row">
              <h3>${this.inviteModalOpen ? 'ROOM PARTY INVITE' : 'VISIT'}</h3>
              <button id="room-friends-close" class="lp-btn lp-btn-white lp-btn-xs" type="button">Close</button>
            </div>
            ${
              this.visitModalOpen
                ? `<div class="sb-btn-row" style="margin-bottom:10px">
                     <button id="room-btn-random" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Random</button>
                   </div>`
                : ''
            }
            <div class="sb-visit-list">
              ${
                this.friendsLoading
                  ? `<p class="sb-hint">Loading Friends List</p>`
                  : this.friends.length === 0
                    ? `<p class="sb-hint">No friends yet :(<br />Go to 'Add Friends' to find new friends!</p>`
                    : this.friends
                        .map(
                          (f) => `
                        <div class="sb-visit-row">
                          <span><strong>${esc(f.avatarName)}</strong></span>
                          <button
                            class="lp-btn lp-btn-green lp-btn-xs"
                            type="button"
                            data-friend-action="${this.inviteModalOpen ? 'invite' : 'visit'}"
                            data-friend-aid="${esc(String(f.avatarNo))}"
                          >
                            ${this.inviteModalOpen ? 'Invite' : 'VISIT'}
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
            <h3>${badge(this.actorPopup.badge)}${esc(this.actorPopup.name)}</h3>
            <div class="sb-btn-row">
              <button id="room-actor-bow" class="lp-btn lp-btn-blue lp-btn-sm" type="button">Hello</button>
              <button id="room-actor-heart" class="lp-btn lp-btn-coral lp-btn-sm" type="button">Give Hearts</button>
              <button id="room-actor-report" class="lp-btn lp-btn-white lp-btn-sm" type="button">Report</button>
              <button id="room-actor-close" class="lp-btn lp-btn-white lp-btn-sm" type="button">Close</button>
            </div>
          </div>
        </div>
      `
          : ''
      }
    `;

    host.querySelector('#room-btn-back')?.addEventListener('click', () => {
      if (this.editMode) void this.leaveEditor();
      else if (isLive) this.leaveParty();
      else this.deps.onBack();
    });
    host.querySelector('#room-btn-quest')?.addEventListener('click', () => this.deps.onQuest());
    host.querySelector('#room-btn-party-set')?.addEventListener('click', () => {
      this.partyMenuOpen = !this.partyMenuOpen;
      this.renderOverlay();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-party-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.partyAct;
        this.partyMenuOpen = false;
        if (act === 'invite') void this.openFriendsModal('invite');
        else if (act === 'visit') void this.openFriendsModal('visit');
        else if (act === 'end') this.handleEndParty();
        else if (act === 'leave') this.leaveParty();
      });
    });
    host.querySelector('#room-phone-menu-btn')?.addEventListener('click', () => {
      this.phoneMenuOpen = !this.phoneMenuOpen;
      this.renderOverlay();
    });
    host.querySelector('#room-phone-menu-bg')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.phoneMenuOpen = false;
        this.renderOverlay();
      }
    });
    host.querySelectorAll<HTMLButtonElement>('[data-rm-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.rmAct;
        this.phoneMenuOpen = false;
        this.renderOverlay(); // the sheet must not wait behind the screen that opens
        if (act === 'closet') this.deps.onStudio('closet');
        else if (act === 'deco') void this.enterEditMode();
        else if (act === 'petbook') this.deps.onScreen('petbook');
        else if (act === 'party') this.startOrJoinParty();
        else if (act === 'owner-garden') this.deps.onGarden(this.hostAid || this.selfAid, this.hostName);
        else if (act === 'home') this.deps.onBack();
        else if (act === 'myroom') {
          this.leaveParty();
          void this.loadRoom(this.selfAid, 1);
        } else if (act === 'random') void this.handleRandomRoom();
        else if (act === 'petshop') this.deps.onScreen('petshop');
        else if (act === 'fashion') this.deps.onStudio('fashion');
        else if (act === 'face') this.deps.onStudio('faceshop');
        else if (act === 'interior') this.deps.onScreen('interior');
        else if (act === 'gacha') this.deps.onScreen('gacha');
        else if (act === 'visit') void this.openFriendsModal('visit');
      });
    });

    host.querySelectorAll<HTMLButtonElement>('[data-floor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = Number(btn.dataset.floor);
        this.partyMenuOpen = false;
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
    host.querySelector('#room-btn-exit-edit')?.addEventListener('click', () => void this.leaveEditor());
    host.querySelector('#room-btn-reset-edit')?.addEventListener('click', () => {
      if (!this.savedLayout) return;
      this.draftLayout = cloneLayout(this.savedLayout);
      this.selectedSeq = null;
      this.renderer?.setEditMode(true, null);
      this.renderer?.setLayout(this.draftLayout);
      this.renderOverlay();
    });
    host.querySelector('#room-btn-toggle-drawer')?.addEventListener('click', () => {
      this.editDrawerOpen = !this.editDrawerOpen;
      this.renderOverlay();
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
    host.querySelector('#room-actor-report')?.addEventListener('click', () => {
      const target = this.actorPopup;
      if (!target) return;
      this.actorPopup = null;
      this.renderOverlay();
      void reportAvatar(target.aid, target.name, (c) => this.party?.sendReport(roomReport(target.aid, target.name, c)));
    });
    host.querySelector('#room-actor-bow')?.addEventListener('click', () => {
      if (this.actorPopup) {
        this.greet(this.actorPopup.aid);
        this.actorPopup = null;
        this.renderOverlay();
      }
    });
    host.querySelector('#room-actor-heart')?.addEventListener('click', () => {
      const target = this.actorPopup;
      if (!target) return;
      this.actorPopup = null;
      void this.giveHeart(target.aid, target.name);
    });
  }
}
