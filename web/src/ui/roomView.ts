import { CHORES, CHORE_GLAD_MS, enterRoom, finishChore, type Chore } from '../net/chores';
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
  pickRoomMusicPath,
  removeRoomPreset,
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
import { resolveAssetUrl } from '../net/urls';
import { ChatBar } from './chatBar';
import { NOT_MAIN_PET, NO_EMOTE_RIDING, art, ask, askToDismount, backButton, badge, choose, errorText, esc, icon, keepFocus, tell } from './dom';
import { bindHScrollStrip, hscrollChromeHtml, roomEditFillerCount } from './hscroll';
import { petAdopted, petInfo, petWaiting } from './petPopups';
import { showQuestComplete } from './questComplete';
import { showQuestProgress } from './questProgress';
import { itemArt } from './screens/shop';
import { shareLink } from './screens/shareLink';
import { transition } from './transition';
import type { IsoActor } from '../world/isoView';
import { RoomRenderer } from '../world/roomRenderer';
import { fit, pile, placed, saveProblem, squareTileAt, standingOn, turn } from '../world/roomEdit';

export interface RoomControllerDeps {
  /** Out by the door, into the Garden of the room's owner. */
  onGarden: (aid: string, name: string) => void;
  /** Back button on phones returns to the player's own Garden. */
  onBack: () => void;
  onQuest: () => void;
  onProfile: (aid: string) => void;
  questBadge: () => boolean;
  onStudio: (mode: 'closet' | 'fashion' | 'faceshop') => void;
  onScreen: (kind: 'petbook' | 'petshop' | 'interior' | 'gacha' | 'sets' | 'remodel' | 'recycle') => void;
  /** The connection fell; the shell enters again. */
  onLost: () => void;
  cdnHost: () => string;
  onBalanceChanged: () => void;
}

/** The drawer's groups with their categories, in the server's codes [S] `NaMyRoomEditLayer::MakeCategoryInfos` 0x2146bb8. */
export const EDIT_GROUPS: ReadonlyArray<{ icon: string; label: string; kinds: ReadonlyArray<readonly [string, string]> }> = [
  { icon: 'all', label: 'All', kinds: [] },
  { icon: 'category_02', label: 'Interior', kinds: [['UTABL', 'Tables'], ['UCHAIR', 'Chairs'], ['UBAD', 'Beds'], ['UDRES', 'Storage'], ['UKICH', 'Kitchen'], ['UBATH', 'Bath']] },
  { icon: 'category_03', label: 'Audio', kinds: [['UVOICE', 'Voice'], ['UPLAYER', 'Audio'], ['UMEDIA', 'Multimedia'], ['UPROD', 'Appliances']] },
  { icon: 'category_04', label: 'Accessories', kinds: [['UPROP', 'Accessories'], ['UPLANT', 'Plants'], ['UFOOD', 'Food'], ['UALBM', 'Diary']] },
  { icon: 'category_05', label: 'Wallpaper', kinds: [['UWLPP', 'Wallpaper'], ['UFLOR', 'Flooring']] },
  { icon: 'category_06', label: 'Door', kinds: [['UWNDW', 'Window'], ['UDOOR', 'Door'], ['UWLDC', 'Wall Decoration'], ['UFLDC', 'Floor Accessory']] },
  { icon: 'category_08', label: 'Pets', kinds: [['UDOGINT', 'Puppy'], ['UCATINT', 'Kitten'], ['UTOYINT', 'Toys'], ['URIDEINT', 'Ride']] },
];
/** Tiles added each time the end of the strip is reached; a player can own thousands of things. */
const EDIT_PAGE = 30;
const NOT_PLACED = 'Some items have not yet been placed. Please finish placing items first.';
const isPetItem = (cd: string): boolean => /^..(PI|MP)/.test(cd);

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
  /** The drawer with the player's things, the slots, or neither, so that the whole room shows. */
  private editPanel: 'items' | 'save' | 'load' | null = null;
  private editGroup = 0;
  /** One category of the group; empty for all of them. */
  private editKind = '';
  private editShown = EDIT_PAGE;
  private selectedSeq: string | null = null;
  /** The room before the selected thing was picked up; it goes back there when it does not fit. */
  private beforeEdit: RoomLayoutData | null = null;
  /** What the player wanted when the slots opened; it follows once the room is saved. */
  private afterSave: () => void = () => undefined;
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
  private roomMusicPath = '';
  /** Counts the rooms entered: an answer for one before is late. */
  private visit = 0;
  private notice: { kind: 'ok' | 'err'; text: string } | null = null;

  constructor(deps: RoomControllerDeps) {
    this.deps = deps;
  }

  mount(
    container: HTMLElement,
    selfAid: string,
    selfName: string,
    targetHostAid?: string,
    initialFloor?: number,
    startEdit = false,
  ): void {
    this.container = container;
    this.selfAid = selfAid;
    this.selfName = selfName || 'Avatar';
    const nextHost = targetHostAid || this.hostAid || selfAid;
    this.hostAid = nextHost;
    if (initialFloor && initialFloor >= 1 && initialFloor <= 3) {
      this.currentFloor = initialFloor;
    }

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
        onEditSelect: (seq) => this.select(seq),
        onEdit: (what) => this.editSelected(what),
        onEditTouch: () => this.showPanel(null),
        onButton: (aid, kind) => (kind === 'hi' ? this.greet(aid) : void this.giveHeart(aid, this.hostName)),
        onDoor: () => this.deps.onGarden(this.hostAid || this.selfAid, this.hostName),
        onLocalWalk: (move) => {
          this.party?.sendMove(move);
        },
        onAction: (action, dir) => {
          if (action !== 19) this.party?.sendAction(action, dir); // others do not see that one [S] `ActionHeroAvatar` 0x1fc14ac
        },
        onChore: (chore, item) => void this.doChore(chore, item),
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
    const rejoin = !startEdit && this.rejoin && nextHost === this.hostAid;
    this.rejoin = false;
    void this.loadSelfAndRoom(nextHost, this.currentFloor).then(() => {
      if (!this.container) return;
      if (startEdit && this.isOwner()) void this.enterEditMode();
      else if (rejoin) this.startOrJoinParty();
    });
  }

  get activeFloor(): number {
    return this.currentFloor;
  }

  get isPartyLive(): boolean {
    return this.partyStatus === 'live';
  }

  get isViewingOwnRoom(): boolean {
    return Boolean(this.container) && this.isOwner();
  }

  async reloadOwnRoom(floor?: number): Promise<void> {
    if (!this.container || !this.isOwner() || !this.selfAid) return;
    const targetFloor = floor && floor >= 1 && floor <= 3 ? floor : this.currentFloor;
    await this.loadRoom(this.selfAid, targetFloor);
  }

  async enterOwnRoomEdit(floor?: number): Promise<void> {
    if (!this.container || !this.selfAid) return;
    const targetFloor = floor && floor >= 1 && floor <= 3 ? floor : this.currentFloor;
    await this.loadRoom(this.selfAid, targetFloor);
    if (this.container && this.isOwner()) await this.enterEditMode();
  }

  unmount(): void {
    this.visit++;
    delete document.body.dataset.roomMode;
    this.roomMusicPath = '';
    soundEngine.setRoomRecord('');
    this.phoneMenuOpen = false;
    this.partyMenuOpen = false;
    this.rejoin = false;
    this.partyStatus = 'disconnected'; // the room is left as well: nothing of it is to be loaded again
    this.leaveParty();
    this.renderer?.destroy();
    this.renderer = null;
    this.container = null;
  }

  /** Syncs placed Room Music Player (`RUMP*`, cat 34) custom BGM (`NaMyRoomBaseScene::PlayInteriorBGM` 0x2283208 [S]). */
  private syncRoomMusic(layout: RoomLayoutData | null): void {
    this.roomMusicPath = pickRoomMusicPath(layout, this.roomMusicPath);
    soundEngine.setRoomRecord(this.roomMusicPath);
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
      this.showRoom(hostAid, floor, res);
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private showRoom(hostAid: string, floor: number, res: { name?: string; ownMaxGroundLevel: string; roomInfo: RoomLayoutData }): void {
    this.hostAid = hostAid;
    this.hostName = hostAid === this.selfAid ? this.selfName : res.name || 'Avatar';
    void this.loadHeart(hostAid);
    this.currentFloor = floor;
    this.maxFloors = maxFloorNumber(res.ownMaxGroundLevel);
    this.savedLayout = cloneLayout(res.roomInfo);
    this.draftLayout = cloneLayout(res.roomInfo);

    this.syncRoomMusic(this.draftLayout);
    soundEngine.setSceneBgm(this.isOwner() ? 'myroom' : 'friendroom');
    this.renderer?.setEditMode(false, null);
    this.renderer?.setLayout(this.draftLayout, true);
    this.renderer?.setLocalActor(this.selfAid, this.selfName, this.selfAppearance, hostAid !== this.selfAid);
    this.renderOverlay();
    void this.loadPets();
    void this.loadChores();
  }

  // ---------------------------------------------------------------------------
  // Chores and cravings
  // ---------------------------------------------------------------------------

  /** Every time a room is entered, by oneself, at a party and after Room Deco [S] `NaRoutineLoadMyRoomJson::LoadFinal` 0x22ca74c. */
  private async loadChores(): Promise<void> {
    const visit = ++this.visit;
    this.renderer?.setChores([]);
    if (!this.hostAid || !this.container) return;
    const list = await enterRoom(this.hostAid).catch(() => []);
    if (visit === this.visit && !this.editMode) this.renderer?.setChores(list);
  }

  /** The avatar is at it: the day's count shows at once, the avatar is glad and the Gems come a second later. */
  private async doChore(chore: Chore, item: string): Promise<void> {
    const visit = this.visit;
    let done;
    try {
      done = await finishChore(this.hostAid, item);
    } catch (err) {
      if (visit === this.visit) this.renderer?.freeChore(chore);
      return void (await tell(errorText(err)));
    }
    if (!done) {
      if (visit === this.visit) this.renderer?.dropChore(chore);
      return;
    }
    const { quest } = CHORES[chore];
    if (quest && this.container && done.count < done.goal) showQuestProgress(this.container, quest.picture, quest.text, done.count, done.goal);
    if (quest && done.complete > 0) {
      showQuestComplete(quest.done, done.complete, this.deps.cdnHost());
      this.deps.onBalanceChanged();
    }
    const { gems } = done;
    setTimeout(() => {
      if (visit === this.visit) this.renderer?.choreDone(chore, gems);
      this.deps.onBalanceChanged();
    }, CHORE_GLAD_MS);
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
    this.visit++;
    this.renderer?.setChores([]);
    this.phoneMenuOpen = false;
    this.partyMenuOpen = false;
    this.editPanel = null;
    this.selectedSeq = null;
    this.draftLayout = cloneLayout(this.savedLayout);
    this.renderer?.setEditMode(true, null);
    this.renderer?.setLayout(this.draftLayout);
    this.notice = null;
    this.renderOverlay();
    await this.loadBox();
    // The original starts with one thing in hand [S] `SetRoomEditMode` 0x2222db8.
    const free = this.editMode && !this.selectedSeq && !this.editPanel ? this.draftLayout.item.filter((p) => !p.on) : [];
    if (free.length) this.select(free[Math.floor(Math.random() * free.length)].seq);
  }

  /** What the player owns and which floor uses it; asked again when the drawer opens, for the shops can be visited meanwhile. */
  async loadBox(): Promise<void> {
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

  /**
   * Every way out of the editor: at once when nothing has changed, else through the slots, where the room is saved
   * [S] `CButtonHandlerForBackAndSave` 0x20f5284, `ShowSaveRoomMessageBox` 0x20e6f70. NO stays in the editor (`OnPopupButton`).
   */
  private async saveThen(question: string, then: () => void): Promise<void> {
    if (!(await this.allPlaced())) return;
    if (!this.changed) return then();
    if ((question && !(await ask(question, 'YES', 'NO'))) || !this.draftLayout || !this.renderer) return;
    const problem = saveProblem(this.draftLayout, this.renderer.infoOf);
    if (problem) return void tell(problem);
    this.afterSave = then;
    this.showPanel('save');
  }

  private get changed(): boolean {
    return JSON.stringify(this.draftLayout) !== JSON.stringify(this.savedLayout);
  }

  private exitEditMode(discard: boolean): void {
    if (discard && this.savedLayout) {
      this.draftLayout = cloneLayout(this.savedLayout);
      this.renderer?.setLayout(this.draftLayout);
      this.syncRoomMusic(this.draftLayout);
    }
    this.editMode = false;
    this.selectedSeq = null;
    this.beforeEdit = null;
    this.renderer?.setEditMode(false, null);
    this.renderOverlay();
    void this.loadChores();
  }

  /** Shows the room as it is now, with the selected thing in hand. */
  private showDraft(): void {
    if (!this.draftLayout) return;
    this.syncRoomMusic(this.draftLayout);
    this.renderer?.setLayout(this.draftLayout);
    this.renderer?.setEditMode(true, this.selectedSeq);
    this.renderOverlay();
  }

  private showPanel(panel: 'items' | 'save' | 'load' | null): void {
    if (panel === this.editPanel) return;
    this.editPanel = panel;
    if (panel) {
      this.settle(); // what is in hand is put down [S] `ShowEditMenu` 0x20e76d4
      void this.loadBox();
    }
    this.showDraft();
  }

  /** Puts down what is in hand: where it is, or back where it was when it does not fit [S] `DoRevertWithLocate` 0x29fc534. */
  private settle(): void {
    const p = this.draftLayout && placed(this.draftLayout, this.selectedSeq ?? undefined);
    if (p && this.renderer && !fit(this.draftLayout!, p, this.renderer.infoOf).ok) this.draftLayout = this.beforeEdit;
    this.selectedSeq = null;
    this.beforeEdit = null;
  }

  private select(seq: string): void {
    this.settle();
    if (!this.draftLayout) return;
    this.beforeEdit = cloneLayout(this.draftLayout);
    this.selectedSeq = seq;
    this.editPanel = null;
    soundEngine.playClipSound(73);
    this.showDraft();
  }

  private editSelected(what: 'done' | 'turn' | 'store' | 'outside'): void {
    const l = this.draftLayout;
    const p = l && placed(l, this.selectedSeq ?? undefined);
    if (!p || !this.renderer) return;
    if (what === 'done') {
      soundEngine.playSfx('click');
      this.settle();
    } else if (what === 'turn') {
      soundEngine.playSfx('turn');
      turn(l, p, this.renderer.infoOf);
    } else if (what === 'outside') {
      // Back to where it was taken from; a thing from the box comes out of it once more [S] `TouchEnd` 0x29fc1d0.
      if (!this.beforeEdit) return;
      this.draftLayout = cloneLayout(this.beforeEdit);
      if (!placed(this.draftLayout, p.seq)) {
        this.selectedSeq = null;
        this.beforeEdit = null;
        const it = this.inventory.find((i) => i.seq === p.seq);
        if (it) return void this.placeInventoryItem(it);
      }
    } else {
      soundEngine.playSfx('delete');
      const gone = new Set(pile(l, p.seq)); // what stands on it goes back to the box as well
      for (const key of ['floorItem', 'wallItem', 'item'] as const) l[key] = l[key].filter((x) => !gone.has(x.seq));
      this.selectedSeq = null;
      this.beforeEdit = null;
    }
    this.showDraft();
  }

  private async placeInventoryItem(it: InteriorInventoryItem): Promise<void> {
    if (!this.draftLayout || !this.renderer) return;
    if (this.usedOtherFloors.has(it.seq)) return void tell('You are already using this item!\nRemove it from its current floor and try placing it again.');
    if (isWallSurface(it.cd) || isFloorSurface(it.cd)) {
      const wall = isWallSurface(it.cd);
      this.draftLayout[wall ? 'wall' : 'floor'] = { seq: it.seq, cd: it.cd, type: wall ? 'wallTile' : 'floorTile' };
      return this.showDraft();
    }
    if (placed(this.draftLayout, it.seq)) return this.select(it.seq);
    const kind = it.cd.slice(2, 4);
    if (this.currentFloor > 1 && kind === 'AB') return void tell('You can place your diary only on the first floor!');
    if (this.currentFloor > 1 && kind === 'DO') return void tell('You can place the door only on the first floor!');
    if (isPetItem(it.cd) && this.draftLayout.item.filter((p) => isPetItem(p.cd)).length >= 5) {
      if (!(await ask('You can only place up to five pet items in your room at once. Return all pet items to your inventory to place a new one?')) || !this.draftLayout) return;
      this.draftLayout.item = this.draftLayout.item.filter((p) => !isPetItem(p.cd) || standingOn(this.draftLayout!, p.seq).length > 0);
    }

    // It appears in the middle of the screen, or at the back of the right wall [S] `TakeInvenInObject` 0x29ecf48.
    this.settle();
    const before = cloneLayout(this.draftLayout!);
    const layer = itemRoomLayer(it.cd);
    const at = layer === 'wall' ? { x: 0, y: 0 } : squareTileAt(this.renderer.middle, this.draftLayout!.tileSize);
    const row: RoomPlacedItem = { seq: it.seq, cd: it.cd, direction: 'FL', ...at, z: layer === 'wall' ? 3 : 0, layer };
    this.draftLayout![layer === 'floor' ? 'floorItem' : layer === 'wall' ? 'wallItem' : 'item'].push(row);
    this.beforeEdit = before;
    this.selectedSeq = row.seq;
    this.editPanel = null;
    soundEngine.playClipSound(73);
    this.showDraft();
  }

  /** Whether everything stands somewhere; says so when the thing in hand does not. */
  private async allPlaced(): Promise<boolean> {
    const l = this.draftLayout;
    const p = l && placed(l, this.selectedSeq ?? undefined);
    if (p && this.renderer && !fit(l, p, this.renderer.infoOf).ok) {
      await tell(NOT_PLACED);
      return false;
    }
    this.settle();
    this.showDraft();
    return true;
  }

  /** LOAD: without a full slot the original offers to save one [S] message 10368. */
  private async openPresets(): Promise<void> {
    this.settle();
    this.showDraft();
    if (this.presets.length) return this.showPanel('load');
    if (!(await ask('No room data available.\nSave current room data?', 'YES', 'NO')) || !this.editMode) return;
    this.afterSave = () => this.exitEditMode(false);
    this.showPanel('save');
  }

  /** A tap on a slot [S] `NaMyRoomPresetLayer::MsgProc` 0x1fb69bc: it is laid out, or takes the room, which is saved with it. */
  private async usePreset(slot: number): Promise<void> {
    const l = this.draftLayout;
    if (!l || !this.savedLayout || !this.renderer || this.saving) return;
    const full = this.presets.some((s) => s.presetSeq === slot);
    if (this.editPanel === 'load' && !full) return;
    if (this.editPanel === 'save') {
      const problem = saveProblem(l, this.renderer.infoOf);
      if (problem) return void tell(problem);
      if (full && !(await ask('Erase the old room data and\noverwrite with new data?', 'YES', 'NO'))) return;
    }
    this.saving = true;
    try {
      if (this.editPanel === 'load') {
        const loaded = await loadRoomPreset(slot, l.groundLevel);
        if (loaded.tileSize > l.tileSize) return void tell('You cannot add items to rooms that exceed its current size.');
        this.draftLayout = { ...loaded, groundLevel: l.groundLevel, tileSize: l.tileSize };
        this.editPanel = null;
        return this.showDraft();
      }
      if (this.changed) {
        if (!(await saveRoomLayout(buildRoomSavePayload(this.savedLayout, l)))) return void tell('Please try again later.');
        this.savedLayout = cloneLayout(l);
      }
      const thumbnail = this.renderer.capturePresetThumbnail();
      if (!(await saveRoomPreset(slot, l, thumbnail))) return void tell('Unable to save to Quick Picks. \nPlease wait a moment before trying again.');
      soundEngine.playSfx('save');
      this.presets = (await fetchRoomPresets()).slots;
      this.showPanel(null);
      this.afterSave();
      this.setNotice('ok', 'Saved.');
    } catch (err) {
      await tell(errorText(err));
    } finally {
      this.saving = false;
    }
  }

  private async deletePreset(slot: number): Promise<void> {
    if (!(await ask('Delete saved room?', 'YES', 'NO'))) return;
    try {
      await removeRoomPreset(slot);
      this.presets = (await fetchRoomPresets()).slots;
      this.setNotice('ok', 'Deleted.');
    } catch {
      this.setNotice('err', 'Failed to delete.');
    }
  }

  /** RESET: the room as it was saved, or bare but for its floor and wallpaper [S] `ResetInObjectData` 0x29e8008. */
  private async resetRoom(): Promise<void> {
    const pick = await choose('', ['Reset', 'Empty']);
    if (pick < 0 || !this.savedLayout || !this.draftLayout) return;
    this.draftLayout = pick === 0 ? cloneLayout(this.savedLayout) : { ...this.draftLayout, floorItem: [], wallItem: [], item: [] };
    this.selectedSeq = null;
    this.beforeEdit = null;
    this.showDraft();
  }

  /** The room is left for a shop. */
  private shop(kind: Parameters<RoomControllerDeps['onScreen']>[0]): () => void {
    return () => {
      this.exitEditMode(false);
      this.deps.onScreen(kind);
    };
  }

  private async remodel(): Promise<void> {
    this.settle();
    this.showDraft();
    if (this.changed) return this.saveThen('Save your changes and\ngo to the Remodeling Shop?', this.shop('remodel'));
    if (await ask("Change your room's size in \nthe Remodeling Shop.\nGo there now?", 'YES', 'NO')) this.shop('remodel')();
  }

  /** The SHOP button's list [S] `NaMyRoomEditLayer::CButtonHandler` 0x21949b0, without Select and Story World. */
  private async goShopping(): Promise<void> {
    const shops = [['Remodel', 'remodel'], ['Sets', 'sets'], ['Interior', 'interior'], ['Pets', 'petshop'], ['Gacha', 'gacha']] as const;
    const pick = shops[await choose('SHOP', shops.map(([label]) => label))];
    if (pick) await this.saveThen('Save and move to the shop?', this.shop(pick[1]));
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
          void this.loadChores();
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
    if (this.partyStatus === 'live') void this.loadChores();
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
      this.showRoom(res.hostAvatarId, 1, res);
    } catch (err) {
      this.setNotice('err', errorText(err));
    }
  }

  private boxItems(): InteriorInventoryItem[] {
    const kinds = this.editKind ? [this.editKind] : EDIT_GROUPS[this.editGroup].kinds.map(([id]) => id);
    if (!kinds.length) return this.inventory;
    // Cherry maps room music players (`RUMP*`) to `UENVI`, so show them under Audio (`UPLAYER`) too.
    const expanded = kinds.includes('UPLAYER') ? [...kinds, 'UENVI'] : kinds;
    return this.inventory.filter((it) => expanded.includes(it.categoryCode));
  }

  /** `RoomEdit.plist`: the bottom bar with the drawer of things or the slots above it. */
  private renderEditDrawer(): string {
    const l = this.draftLayout;
    if (!this.editMode || !l) return '';
    const ui = (name: string) => art(`/ui_assets/UIImage_hd/${name}.png`);
    const button = (id: string, picture: string, label: string) => `<button id="${id}" class="lp-closet-icon-btn" type="button" aria-label="${label}" title="${label}">${ui(picture)}</button>`;
    let panel = '';
    if (this.editPanel === 'items') {
      const group = EDIT_GROUPS[this.editGroup];
      const inUse = new Set([...allPlacedItems(l).map((p) => p.seq), l.floor.seq, l.wall.seq, ...this.usedOtherFloors]);
      const rows = this.boxItems();
      const shown = rows.slice(0, this.editShown);
      const picture = (cd: string) => itemArt(cd, this.deps.cdnHost());
      const fillers = shown.length >= rows.length ? roomEditFillerCount(rows.length) : 0;
      panel = `
        <nav class="lp-edit-cats" data-keep="edit-cats">
          ${
            group.kinds.length
              ? `<button class="lp-edit-up" type="button" data-group="0" aria-label="All">${ui('common_btn_interior_back_01')}</button>
                 ${[['', group.label] as const, ...group.kinds].map(([id, label], i) => `<button type="button" data-kind="${id}" aria-pressed="${this.editKind === id}">${i ? esc(label) : 'All'}</button>`).join('')}`
              : EDIT_GROUPS.map((g, i) => `<button class="lp-edit-cat" type="button" data-group="${i}" aria-pressed="${i === this.editGroup}" aria-label="${g.label}">${ui(`interior_deco_${g.icon}${i === this.editGroup ? '_on' : ''}`)}</button>`).join('')
          }
        </nav>
        <div class="lp-edit-strip-wrap">
          <div class="lp-edit-strip" data-keep="edit-items-${this.editGroup}-${this.editKind}">
            ${shown
              .map(
                (it) => `<button class="lp-edit-tile" type="button" data-place-seq="${esc(it.seq)}" data-item="${esc(it.cd)}" aria-pressed="${inUse.has(it.seq)}" aria-label="${esc(it.cd)}">
                  ${picture(it.cd)}${inUse.has(it.seq) ? `<i>${ui('common_flag_inuse_interior')}</i>` : ''}</button>`,
              )
              .join('')}
            ${Array.from(
              { length: fillers },
              () => `<button class="lp-edit-tile lp-edit-blank" type="button" data-edit-shop-blank aria-label="SHOP">${ui('common_deco_blank')}</button>`,
            ).join('')}
            ${shown.length < rows.length ? '<i class="lp-edit-more"></i>' : ''}
          </div>
          ${hscrollChromeHtml('Room items')}
        </div>`;
    } else if (this.editPanel) {
      // Which text belongs to which [S] `NaMyRoomPresetLayer::SetUI` 0x1eeea20.
      panel = `
        <p class="lp-preset-head">${this.editPanel === 'load' ? 'Select a save slot.' : 'No room data available. Save current room data?'}</p>
        <div class="lp-presets" data-keep="edit-presets">
          ${Array.from({ length: 9 }, (_, i) => {
            const slot = this.presets.find((s) => s.presetSeq === i + 1);
            const shot = slot?.representImagePath ? resolveAssetUrl(slot.representImagePath, '') : '';
            return `<div><button type="button" data-preset="${i + 1}" data-full="${Boolean(slot)}" aria-label="Presets ${i + 1}"><b>${i + 1}</b>${slot ? (shot ? art(shot) : `<span>${slot.tileSize}×${slot.tileSize}</span>`) : ui('roomedit_preset_empty')}</button>${slot ? `<button class="lp-preset-x" type="button" data-preset-x="${i + 1}" aria-label="Delete ${i + 1}">${ui('roomedit_preset_btn_delete')}</button>` : ''}</div>`;
          }).join('')}
        </div>`;
    }
    return `
      <div class="sb-room-editor-drawer" data-panel="${this.editPanel ?? ''}">
        ${this.editPanel === 'items' ? `<button id="room-btn-remodel" class="lp-edit-remodel" type="button" aria-label="Remodeling Shop">${ui('btn_remodelingshop')}</button>` : ''}
        ${panel}
        <div class="sb-room-edit-footer lp-room-edit-bar">
          ${
            this.editPanel === 'save' || this.editPanel === 'load'
              ? '<span></span><span></span><span></span>'
              : `${this.editPanel ? button('room-btn-recycle', 'common_btn_recycle', 'Recycle') : button('room-btn-reset-edit', 'common_btn_reset', 'Reset')}
          <button id="room-btn-load" class="lp-closet-save lp-edit-load" type="button">LOAD</button>
          <button id="room-btn-save" class="lp-closet-save" type="button">SAVE</button>`
          }
          ${this.editPanel ? button('room-btn-toggle-drawer', 'myroom_btn_inventory_close', 'Hide items') : button('room-btn-toggle-drawer', 'myroom_btn_inventory_open', 'Show items')}
        </div>
      </div>
    `;
  }

  private renderOverlay(): void {
    const host = this.container?.querySelector<HTMLElement>('#sb-room-overlay');
    if (host) keepFocus(host, () => this.drawOverlay(host));
    if (this.chat) {
      this.chat.root.hidden =
        this.partyStatus !== 'live' || this.editMode || this.visitModalOpen || this.inviteModalOpen;
    }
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
               ${owner ? `<button class="lp-myroom-share" type="button" data-rm-act="share">${art('/ui_assets/UIImage_hd/myroom_img_copy_url_icon.png')}<span>Share Your Room</span></button>` : '' /* [S] `InitForRoomType` 0x221e1a8 */}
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
          ${owner && !this.editMode && !isLive ? `<button id="room-btn-share" class="lp-top" type="button">${icon('fashion_quest_btn_stroke_share')}Share Your Room</button>` : ''}
          ${
            isLive && owner
              ? `<button id="room-btn-invite" class="lp-top" type="button">${icon('home_380_icon_add')}INVITE</button>
                 <button id="room-btn-end-party" class="lp-top" type="button">${icon('room_party_end_icon')}End Party</button>`
              : isLive
                ? `<button id="room-btn-leave-party" class="lp-top" type="button">${icon('room_party_end_icon')}Leave</button>`
                : ''
          }
          ${!owner && !this.editMode ? `<button id="room-btn-mine" class="lp-top" type="button">${icon('myroom_ic_myroom')}My Room</button>` : ''}
          ${this.editMode ? '' : `<button id="room-btn-visit" class="lp-top" type="button">${icon('myroom_ic_random')}VISIT</button>`}
        </div>
        ${this.editMode ? '<button id="room-btn-exit-edit" class="lp-top lp-desk-only" type="button">Back</button><button id="room-btn-shop" class="lp-edit-shop" type="button">SHOP</button>' : ''}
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
      if (this.editMode) void this.saveThen('Save and move to your room?', () => this.exitEditMode(false));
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
        else if (act === 'share') void shareLink('room', this.selfAid);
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
    host.querySelector('#room-btn-share')?.addEventListener('click', () => {
      void shareLink('room', this.selfAid);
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
    const click = (selector: string, run: (b: HTMLElement) => void) => host.querySelectorAll<HTMLElement>(selector).forEach((b) => b.addEventListener('click', () => run(b)));
    click('#room-btn-exit-edit', () => void this.saveThen('Save and move to your room?', () => this.exitEditMode(false)));
    click('#room-btn-shop', () => void this.goShopping());
    click('#room-btn-recycle', () => {
      this.settle();
      void this.saveThen('Save before moving?', () => this.deps.onScreen('recycle'));
    });
    click('#room-btn-remodel', () => void this.remodel());
    click('#room-btn-reset-edit', () => void this.resetRoom());
    click('#room-btn-toggle-drawer', () => this.showPanel(this.editPanel ? null : 'items'));
    click('#room-btn-load', () => void this.openPresets());
    click('#room-btn-save', () => void this.saveThen('', () => this.exitEditMode(false)));
    click('[data-group]', (b) => {
      [this.editGroup, this.editKind, this.editShown] = [Number(b.dataset.group), '', EDIT_PAGE];
      this.renderOverlay();
    });
    click('[data-kind]', (b) => {
      [this.editKind, this.editShown] = [b.dataset.kind ?? '', EDIT_PAGE];
      this.renderOverlay();
    });
    click('[data-place-seq]', (b) => {
      const found = this.inventory.find((x) => x.seq === b.dataset.placeSeq);
      if (found) void this.placeInventoryItem(found);
    });
    click('[data-edit-shop-blank]', () => void this.goShopping());
    click('[data-preset]', (b) => void this.usePreset(Number(b.dataset.preset)));
    click('[data-preset-x]', (b) => void this.deletePreset(Number(b.dataset.presetX)));
    const stripWrap = host.querySelector<HTMLElement>('.lp-edit-strip-wrap');
    const strip = host.querySelector<HTMLElement>('.lp-edit-strip');
    if (stripWrap && strip) bindHScrollStrip(stripWrap, strip);
    const end = host.querySelector('.lp-edit-more');
    if (end) {
      const watch = new IntersectionObserver(
        (es) => {
          if (!es.some((e) => e.isIntersecting)) return;
          watch.disconnect();
          this.editShown += EDIT_PAGE;
          this.renderOverlay();
        },
        { root: strip, rootMargin: '0px 140px 0px 0px' },
      );
      watch.observe(end);
    }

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
