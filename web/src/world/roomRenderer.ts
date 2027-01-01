import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { EffectSet } from '../avatar/effects';
import { itemAssetBasePath } from '../avatar/itemcode';
import { CHORES, GEM_PICTURES, type Chore } from '../net/chores';
import type { RoomPet } from '../net/gameApi';
import { isRoomVoiceItem, type RoomLayoutData, type RoomPlacedItem } from '../net/roomApi';
import { PARTY_SPAWN_TX, PARTY_SPAWN_TY, type PartyMoveState, type PartyPetInfo, type PartyPetMove } from '../net/roomPartyWs';
import type { PetLook, PetScene } from './petPack';
import { resolveAssetUrl } from '../net/urls';
import { decodePng, parseInteriorInfo, type InteriorSprite } from './interior';
import { WALL_ROW, WALL_ROWS, anchor, canTurn, dirIndex, fit, moveTo, onRight, placed, ringSize, roomCorner, spot, wallCell, type InfoOf } from './roomEdit';
import { soundEngine } from '../audio/soundEngine';
import { IsoView, nineSlice, opaqueNear, uiImage, type DrawnLayer, type Hold, type IsoActor, type PlacedObject } from './isoView';
import type { Dir4, WorldPoint } from './iso';

/** A wall item's `z` is its top row (z 3 = a door on the floor). */
const WALL_HEIGHT = WALL_ROWS * WALL_ROW;
/** 1:1 `RenderTextureCommon::SaveToFileRenderTextureImageFromMap` (0x20fba78 [S]) room preset thumbnail size & clear color. */
export const ROOM_PRESET_THUMB_SIDE = 200;
export const ROOM_PRESET_BG = 'rgb(240, 240, 240)';

/**
 * 1:1 `RenderTextureCommon::SaveToFileRenderTextureImageFromMap` (0x20fba78 [S]) framing for a room of `tileSize x tileSize`:
 * matches `v29 = side / (((halfW * (mapH * 0.5)) / hypot(halfW, halfFloorH)) * sqrt(2))` centered on the room bounds.
 */
export function presetThumbnailFrame(tileSize: number, side = ROOM_PRESET_THUMB_SIDE): { camX: number; camY: number; scale: number } {
  const n = Math.max(1, tileSize);
  const mapW = 80 * n;
  const mapH = 40 * n + WALL_HEIGHT;
  const halfW = mapW * 0.5;
  const halfFloorH = 20 * n;
  const diag = Math.hypot(halfW, halfFloorH);
  const scale = side / (((halfW * (mapH * 0.5)) / diag) * Math.SQRT2);
  return { camX: halfW, camY: mapH * 0.5, scale };
}
/** A free place on the floor or a wall, a free one on other furniture, and one that is not free (`interior_data/mask_*`). */
const [FREE, ON_TOP, TAKEN] = ['rgba(251, 195, 0, 0.7)', 'rgba(5, 129, 255, 0.7)', 'rgba(255, 0, 0, 0.7)'];
/** How long the friendship gauge stands over a petted pet: the medal's animation. */
const PET_GAUGE_MS = 2080;

export interface RoomRendererCallbacks {
  /** The player leaves by the door. */
  onDoor: () => void;
  /** Room Deco: a thing was touched, the ring's buttons, and a touch beside everything. */
  onEditSelect: (seq: string) => void;
  onEdit: (what: 'done' | 'turn' | 'store' | 'outside') => void;
  onEditTouch: () => void;
  onLocalWalk: (move: PartyMoveState) => void;
  /** The local hero started an automatic random-idle animation (`BeginStateAction` 0x29d22cc). */
  onAction?: (state: number, dir: Dir4) => void;
  /** One of the player's pets sets off, or does something where it is. */
  onPetWalk: (move: PartyPetMove) => void;
  onPetPose: (id: string, clip: number, dir: number) => void;
  onRide: (petId: string, on: boolean) => void;
  onRideBlocked: (petId: string) => void;
  /** The button over a pet: it is petted, or gets a heart. */
  onPetTouch: (pet: RoomPet, heart: boolean) => void;
  /** The button over a pet's furniture while the pet is out. */
  onPetCall: (pet: RoomPet) => void;
  /** A tap on somebody else's pet. */
  onPetTap: (petId: string) => void;
  onActorTap: (actor: IsoActor) => void;
  /** The button over an avatar. */
  onButton: (aid: string, kind: 'hi' | 'heart') => void;
  /** The avatar is at a piece of furniture and does its chore. */
  onChore: (chore: Chore, item: string) => void;
}

interface RoomObject extends PlacedObject {
  placed: RoomPlacedItem;
  /** What stands on it, from back to front. */
  over: RoomObject[];
}

/** A chore of this room; its furniture is picked once everything stands, and may be missing. */
interface ChoreMark {
  chore: Chore;
  seq?: string | null;
  touchedAt?: number;
  /** Since when the server is asked. */
  waiting?: number;
  /** Where its button was drawn last, on the screen. */
  box?: { x: number; y: number; r: number; o: RoomObject };
}

/** Over the avatar's feet [S] `NaQuestManager::kThinkButtonPos` and `kGemEffectPos`, set at 0x153c4e8 and 0x153c514. */
const [THOUGHT, GEM] = [{ x: 30, y: 190 }, { x: 0, y: 190 }];

/** Atlas cell of a floor pattern of `count` cells ([S] `MpManager::FloorPattern` 0x2ba0e00). */
export function floorCell(tx: number, ty: number, count: number): number {
  const v = tx % count;
  return ((v & 1) + 4 * (v >> 1) + 2 * (ty % count)) % count;
}

/** World-px left and bottom edge of a wall item; `corner` is the room's back corner on the floor. */
export function wallOrigin(
  corner: WorldPoint,
  o: { tx: number; ty: number; dir: number },
  z: number,
  sizeX: number,
  sizeY: number,
): { left: number; bottom: number } {
  const onRight = o.dir % 2 === 1;
  const at = onRight ? o.tx : o.ty;
  return {
    left: corner.px + (onRight ? 40 * at : -40 * (at + sizeX)),
    bottom: corner.py - 20 * (at + sizeX) + WALL_ROW * (z - sizeY + 1),
  };
}

/** Every item with 8 in column 35 of the interior table, and no other, has this code [S]. */
const isDoor = (o: RoomObject): boolean => /^RUDO/.test(o.code);

export class RoomRenderer extends IsoView {
  private readonly cb: RoomRendererCallbacks;
  private layout: RoomLayoutData | null = null;
  /** What stands on the floor; the rest hangs in their `over`. */
  private items: RoomObject[] = [];
  private wallItems: RoomObject[] = [];
  /** The thing being placed in Room Deco: it is drawn over everything. */
  private lifted: RoomObject | null = null;
  private editMode = false;
  /** Several people, whose names stand under them. */
  private party = false;
  private petRows: Array<{ row: RoomPet; host: string; busy: boolean }> = [];
  private petCheer: { host: string; id: string; start: number; from: number; to: number; own: boolean } | null = null;
  private readonly petSigns = new EffectSet(this.cache, () => this.cdnHost, 'icon_effect.aniproj', 'icon_effect/');
  private selectedSeq: string | null = null;
  private openDoor: RoomObject | null = null;
  private chores: ChoreMark[] = [];
  private craving: Chore | null = null;
  /** Since when a thing plays what it does when it is used. */
  private readonly used = new Map<string, number>();
  private gemShown: { start: number; gems: number } | null = null;
  private readonly gemNumbers = new EffectSet(this.cache, () => this.cdnHost, 'gem_number_animation.aniproj', 'gem_number_animation/');
  private capturingThumb = false;
  private readonly surfaces = new Map<string, HTMLImageElement | null>();
  private readonly wallCounts = new Map<string, number>();

  constructor(canvas: HTMLCanvasElement, cb: RoomRendererCallbacks) {
    super(canvas);
    this.cb = cb;
    this.mapSize = 12;
  }

  setEditMode(editing: boolean, selectedSeq: string | null): void {
    const changed = editing !== this.editMode;
    this.editMode = editing;
    this.selectedSeq = selectedSeq;
    this.rebuild();
    this.showActors = !editing;
    if (changed) this.frameRoom(editing);
  }

  setLayout(layout: RoomLayoutData, recenter = false): void {
    this.layout = layout;
    this.mapSize = layout.tileSize;
    this.rebuild();
    if (recenter) this.frameRoom(this.editMode);
  }

  /**
   * Captures a 1:1 200x200 PNG room thumbnail (`RenderTextureCommon::SaveToFileRenderTextureImageFromMap` 0x20fba78 [S])
   * with actors, pets, edit grids, and selection rings hidden over the stock `rgb(240, 240, 240)` backdrop.
   */
  capturePresetThumbnail(): string | null {
    if (!this.layout) return null;
    const canvas = document.createElement('canvas');
    canvas.width = ROOM_PRESET_THUMB_SIDE;
    canvas.height = ROOM_PRESET_THUMB_SIDE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const prevSelected = this.selectedSeq;
    const prevOpenDoor = this.openDoor;
    this.capturingThumb = true;
    this.openDoor = null;
    if (prevSelected !== null) {
      this.selectedSeq = null;
      this.rebuild();
    }
    try {
      const frame = presetThumbnailFrame(this.mapSize, ROOM_PRESET_THUMB_SIDE);
      this.renderMapSnapshot(ctx, ROOM_PRESET_THUMB_SIDE, ROOM_PRESET_THUMB_SIDE, frame.camX, frame.camY, frame.scale);
      const dataUrl = canvas.toDataURL('image/png');
      const comma = dataUrl.indexOf(',');
      return comma >= 0 ? dataUrl.slice(comma + 1) : null;
    } catch {
      return null;
    } finally {
      this.capturingThumb = false;
      this.openDoor = prevOpenDoor;
      if (prevSelected !== null) {
        this.selectedSeq = prevSelected;
        this.rebuild();
      }
    }
  }

  /** The point in the middle of the screen. */
  get middle(): WorldPoint {
    return this.toWorld(this.width / 2, this.height / 2);
  }

  readonly infoOf: InfoOf = (p) => this.sprites.get(p.cd, dirIndex(p.direction))?.info ?? null;

  /** Called whenever the layout or something in it has changed. */
  private rebuild(): void {
    const l = this.layout;
    if (!l) return;
    const make = (p: RoomPlacedItem): RoomObject => {
      const at = p.on ? spot(l, p, this.infoOf) : p;
      const over = l.item.filter((o) => o.on === p.seq && o.seq !== this.selectedSeq).map(make);
      return { placed: p, code: p.cd, tx: at.x, ty: at.y, dir: dirIndex(p.direction), over: over.sort((a, b) => a.tx + a.ty - b.tx - b.ty) };
    };
    const seen = (p: RoomPlacedItem) => !p.on && p.seq !== this.selectedSeq;
    this.items = [...l.floorItem, ...l.item].filter(seen).map(make);
    this.wallItems = l.wallItem.filter(seen).map(make);
    const chosen = placed(l, this.selectedSeq ?? undefined);
    this.lifted = chosen ? make(chosen) : null;
  }

  /** Whole room while editing, else the avatar at the original's default zoom. */
  private frameRoom(whole: boolean): void {
    const n = this.mapSize;
    if (whole) {
      this.setZoom(1);
      this.setZoom(Math.min(this.width / (n * 80 + 40), (this.height * 0.75) / (n * 40 + WALL_HEIGHT)) / this.scale);
      this.camX = 40 * n;
      this.camY = (40 * n + WALL_HEIGHT) / 2;
      this.panned = true;
    } else {
      this.setZoom(1);
      this.recenter();
    }
  }

  /** A visitor comes in farther up and greets [S] `NaMyRoomMapManager::DefaultHeroPosition` 0x2222f74. */
  setLocalActor(aid: string, name: string, appearance: AvatarAppearance, visiting = false): void {
    this.localAid = aid;
    const { tx, ty } = this.freeTile({ tx: PARTY_SPAWN_TX, ty: visiting ? 2 : PARTY_SPAWN_TY });
    this.putActor(aid, name, appearance, this.tilePx(tx, ty), true);
    if (visiting) this.playAction(aid, 17);
    this.recenter();
  }

  /** The owner stands in the room while it is visited [S] `NaMyRoomNPCManager::MoveNPCDefaultPos` 0x222703c: tile (5, 4) or near it. */
  setHost(aid: string, name: string, appearance: AvatarAppearance): void {
    if (this.party || aid === this.localAid) return;
    const { tx, ty } = this.freeTile({ tx: 5, ty: 4 });
    this.putActor(aid, name, appearance, this.tilePx(tx, ty), true);
    this.enliven(aid, 'room');
    this.notice('arrive');
    this.host = aid;
  }

  private host = '';

  dropHost(): void {
    if (this.host && !this.party) this.removePartyMember(this.host);
    this.handOver(this.host); // at a party the owner is there in person, under the same number
    this.host = '';
  }

  /** Pets that live in the room, and the player's Main Pet; a party brings its own. */
  setPets(host: string, rows: readonly RoomPet[], mine: { petId: string; skinCode: string } | null): void {
    this.petRows = rows.map((row) => ({ row, host, busy: false }));
    const here = rows.filter((p) => p.exposureYn);
    this.pets.only((p) => (p.owner === host && here.some((h) => h.petId === p.id)) || (p.owner === this.localAid && p.id === mine?.petId));
    for (const p of here) this.pets.put({ id: p.petId, owner: host, code: p.skinCode, home: true, at: this.before(p.itemCode) });
    if (mine) this.pets.put({ id: mine.petId, owner: this.localAid, code: mine.skinCode });
  }

  /** The spot before a piece of furniture. */
  private before(code: string): WorldPoint | null {
    const o = this.everything().find((i) => i.code === code);
    if (!o) return null;
    const c = this.tilePx(o.tx, o.ty);
    return { px: c.px, py: c.py - 40 };
  }

  /** A pet has been petted or given a heart; `gauge` shows its friendship grow, in parts of the whole. */
  cheerPet(id: string, heart: boolean, gauge?: { from: number; to: number; own: boolean }): void {
    const pet = this.petRows.find((p) => p.row.petId === id);
    if (!pet) return;
    pet.busy = true; // one time each; the next list tells more
    this.pets.please(pet.host, id, heart);
    const me = this.actors.get(this.localAid);
    if (!heart && me) {
      me.dir = me.dir === 1 || me.dir === 2 ? 0 : me.dir;
      this.playClip(me, 'pet_pat');
    }
    if (gauge) this.petCheer = { host: pet.host, id, start: performance.now(), ...gauge };
  }

  /** The server did not answer, or said no: its button comes back. */
  freePet(id: string): void {
    const pet = this.petRows.find((p) => p.row.petId === id);
    if (pet) pet.busy = false;
  }

  private toPet = false;

  protected override allowRandomIdle(): boolean {
    return !this.editMode;
  }

  protected override onHeroRandomIdle(state: number, dir: Dir4): void {
    this.cb.onAction?.(state, dir);
  }

  protected override onHeroWalk(end: WorldPoint): void {
    if (!this.toChore) this.notice(this.toPet ? 'come' : 'elsewhere', end);
  }

  // ---- chores ----

  private toChore = false;

  /** The chores of the room that was just entered; those of the one before are gone [S] `NaQuestManager::ReqRoomEnter` 0x22b2ec4. */
  setChores(list: readonly Chore[]): void {
    this.chores = list.map((chore) => ({ chore }));
    this.craving = list.find((c) => CHORES[c].desire) ?? null;
    this.used.clear();
  }

  /** One piece of furniture for each, any of the right kind [S] `CInObjectCache::GetSerialForQuest` 0x29e81d0. */
  private placeChores(): void {
    if (!this.settled) return;
    for (const m of this.chores) {
      if (m.seq !== undefined) continue;
      const { use, kinds } = CHORES[m.chore];
      const fit = this.everything().filter((o) => kinds.test(o.code) && this.sprites.get(o.code, o.dir)?.info.use === use);
      m.seq = fit[Math.floor(Math.random() * fit.length)]?.placed.seq ?? null;
    }
  }

  private choreAt(o: PlacedObject): ChoreMark | undefined {
    const seq = (o as Partial<RoomObject>).placed?.seq;
    return seq === undefined ? undefined : this.chores.find((m) => m.seq === seq);
  }

  /** A touch of the button or of the furniture: the avatar goes there and does it, and the owner of the room comes along [S] `ClickQuestButton` 0x22b75f8. */
  private doChore(m: ChoreMark, o: RoomObject): void {
    const me = this.actors.get(this.localAid);
    const sprite = this.sprites.get(o.code, o.dir);
    if (!me || !sprite || m.waiting !== undefined) return;
    const { state, notice } = CHORES[m.chore];
    // Something on a table is reached from beside the table. `[I]`
    const base = this.items.find((i) => this.everything([i]).includes(o)) ?? o;
    const at = this.beside(base, me);
    const host = this.actors.get(this.host);
    const along = host && this.beside(base, host, at);
    if (state !== undefined && !at) return;
    if (along) this.notice('come', along);
    this.toChore = true;
    if (state === undefined) this.sitOn(o);
    else {
      this.walkTo(at!, () => {
        if (Math.hypot(me.px - at!.px, me.py - at!.py) > 40 || !this.chores.includes(m) || this.blockedByRide()) return;
        me.dir = o.dir <= 1 ? 0 : 3; // as the furniture stands; these clips are drawn from the front only
        this.playAction(this.localAid, state);
        this.cb.onAction?.(state, me.dir);
        if (notice) this.notice(notice);
        if (sprite.info.plays.length && !this.used.has(o.placed.seq)) this.used.set(o.placed.seq, performance.now());
        this.report(m, o);
      }, this.iconSpot(o, sprite));
    }
    this.toChore = false;
  }

  private report(m: ChoreMark, o: PlacedObject): void {
    if (m.waiting !== undefined) return;
    m.waiting = performance.now();
    this.cb.onChore(m.chore, o.code);
  }

  protected override onSat(o: PlacedObject): void {
    const m = this.choreAt(o);
    if (m) this.report(m, o);
  }

  /** The server did not answer: the button can be touched again [S] `OnQuestFailed` 0x22676c8. */
  freeChore(chore: Chore): void {
    const m = this.chores.find((c) => c.chore === chore);
    if (m) m.waiting = undefined;
  }

  dropChore(chore: Chore): void {
    this.chores = this.chores.filter((m) => m.chore !== chore);
    if (this.craving === chore) this.craving = null;
  }

  /** The button goes, the avatar gets up and is glad, and a Gem rises over it [S] `QuestDoneForHero` 0x221a698, `ShowRewardGemEffect` 0x221a318. */
  choreDone(chore: Chore, gems: number): void {
    this.dropChore(chore);
    this.notice('glad');
    const me = this.actors.get(this.localAid);
    if (!me) return;
    this.getUp(me);
    me.dir = 3;
    this.playAction(this.localAid, 16);
    this.cb.onAction?.(16, me.dir);
    if (gems <= 0) return;
    this.gemShown = { start: performance.now(), gems };
    soundEngine.playClipSound(25);
  }

  protected override inUse(o: PlacedObject): { start: number; once: null } | null {
    const start = this.used.get((o as Partial<RoomObject>).placed?.seq ?? '');
    return start === undefined ? null : { start, once: null };
  }

  /** The button belongs to its furniture: who stands before that also stands before the button. */
  protected override drawAbove(ctx: CanvasRenderingContext2D, root: PlacedObject, now: number): void {
    if (this.editMode) return;
    for (const o of this.everything([root as RoomObject])) {
      const m = this.choreAt(o);
      const sprite = m && this.sprites.get(o.code, o.dir);
      if (!m || !sprite) continue;
      const at = this.iconSpot(o, sprite);
      const p = this.toScreen(at.px, at.py + 40);
      m.box = { ...p, r: Math.max(22, 40 * this.scale), o };
      this.drawAniButton(ctx, this.petSigns, CHORES[m.chore].icon, now, { px: at.px, py: at.py - 200 }, this.scale, undefined, {
        touchedAt: m.touchedAt,
        loading: m.waiting === undefined ? undefined : { set: this.petSigns, startedAt: m.waiting },
      });
    }
  }

  /** But a touch reaches it through them. */
  private touchChores(): void {
    this.placeChores();
    for (const m of this.chores) {
      const { box } = m;
      if (!box) continue;
      this.addHitBox(box.x - box.r, box.y - box.r, 2 * box.r, 2 * box.r, () => {
        if (m.waiting !== undefined) return;
        m.touchedAt = performance.now();
        this.doChore(m, box.o);
      });
      m.box = undefined;
    }
  }

  protected override drawOver(ctx: CanvasRenderingContext2D, actor: IsoActor, now: number): void {
    if (!actor.isLocal) return;
    const show = (set: EffectSet, symbol: string, { x, y }: { x: number; y: number }, ms: number, loop: boolean) => {
      const p = this.toScreen(actor.px + x, actor.py + y);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      set.draw(ctx, symbol, ms, loop);
      ctx.restore();
    };
    const desire = this.craving && CHORES[this.craving].desire;
    if (desire) show(this.petSigns, desire.icon, THOUGHT, now, true);
    if (!this.gemShown) return;
    const { start, gems } = this.gemShown;
    show(this.petSigns, '10_gem_get_quest', GEM, now - start, false);
    if (GEM_PICTURES.includes(gems)) show(this.gemNumbers, `${gems}gem`, GEM, now - start, false);
  }

  protected override idleState(state: number): number {
    const desire = this.craving && CHORES[this.craving].desire;
    const me = this.actors.get(this.localAid);
    if (!desire || !me) return state;
    me.dir = me.dir <= 1 ? 0 : 3;
    return desire.state;
  }

  /** The round buttons over pets and their furniture [S] `NaPetStrokeMgr`: 601 call, 602 wait, 603 pat, 604 heart. */
  private drawPetButtons(ctx: CanvasRenderingContext2D, now: number): void {
    for (const pet of this.petRows) {
      const { row, host } = pet;
      const own = host === this.localAid;
      const there = row.exposureYn ? this.pets.find(host, row.petId) : null;
      const item = !row.exposureYn && own && this.everything().find((i) => i.code === row.itemCode);
      if (pet.busy) continue;
      let symbol = '';
      let at: WorldPoint | null = null;
      if (there) {
        symbol = own && row.petTouchableYn ? '29_pet_pat_r' : row.finalLevelYn ? '40_pet_heart_give_r' : '';
        at = { px: there.px, py: there.py + there.tall };
      } else if (item) {
        symbol = row.defaultCallYn ? '30_pet_call_r' : '31_pet_wait_r';
        const top = this.markOver(item);
        at = { px: top.px, py: top.py + 40 };
      }
      if (!symbol || !at) continue;
      const p = this.toScreen(at.px, at.py);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      this.petSigns.draw(ctx, symbol, now);
      ctx.restore();
      const r = Math.max(24, 45 * this.scale);
      this.addHitBox(p.x - r, p.y - r, 2 * r, 2 * r, () => {
        soundEngine.playSfx('click');
        if (there) {
          // The player goes to it first [S] `NaMyRoomMapManager::MoveActor` 0x2224564, and the owner comes along.
          this.toPet = true;
          this.walkTo({ px: there.px, py: there.py + 40 }, () => {
            pet.busy = true;
            this.notice('pet');
            this.cb.onPetTouch(row, symbol.startsWith('40'));
          }, there);
          this.toPet = false;
          return;
        }
        pet.busy = !symbol.startsWith('31');
        this.cb.onPetCall(row);
      });
    }
    const c = this.petCheer;
    const pet = c && this.pets.find(c.host, c.id);
    if (!c || !pet) return;
    const ms = now - c.start;
    const p = this.toScreen(pet.px, pet.py + pet.tall);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(this.scale, this.scale);
    this.petSigns.draw(ctx, c.own && ms > PET_GAUGE_MS ? '000_my_pet_enter' : '000_pet_get_medal', c.own && ms > PET_GAUGE_MS ? ms - PET_GAUGE_MS : ms, false);
    const [bg, bar] = [uiImage('img_minipet_roomeff_gaugebg'), uiImage('img_minipet_roomeff_gauge_bar')];
    if (ms < PET_GAUGE_MS && bg) {
      ctx.drawImage(bg, -50, -26, 100, 52);
      const full = c.from + (c.to - c.from) * Math.min(1, ms / 1000);
      if (bar && full > 0) nineSlice(ctx, bar, -40, -8, Math.max(12, 80 * full), 16, 6);
    }
    ctx.restore();
    if (ms > 2 * PET_GAUGE_MS) this.petCheer = null;
  }

  /** What stands over whom: a greeting to give, a heart, or the wait for the server. */
  buttons: ReadonlyMap<string, 'hi' | 'heart' | 'wait'> = new Map();
  private readonly buttonWait = new Map<string, { kind: 'hi' | 'heart'; touchedAt: number }>();

  private drawButtons(ctx: CanvasRenderingContext2D, now: number): void {
    for (const [aid, kind] of this.buttons) {
      const actor = this.actors.get(aid);
      if (!actor) continue;
      if (kind === 'wait') {
        const prev = this.buttonWait.get(aid);
        const baseSymbol = prev?.kind === 'heart' ? '08_heart_give_r' : '25_room_party_hi_r';
        const touchedAt = prev?.touchedAt ?? now;
        this.drawAniButton(ctx, this.petSigns, baseSymbol, now, actor, this.scale, undefined, {
          touchedAt,
          loading: { set: this.petSigns, startedAt: touchedAt },
        });
        continue;
      }
      this.buttonWait.delete(aid);
      const symbol = kind === 'heart' ? '08_heart_give_r' : '25_room_party_hi_r';
      this.drawAniButton(ctx, this.petSigns, symbol, now, actor, this.scale, () => {
        soundEngine.playSfx('click');
        this.buttonWait.set(aid, { kind, touchedAt: performance.now() });
        this.cb.onButton(aid, kind);
      });
    }
    for (const aid of [...this.buttonWait.keys()]) {
      if (!this.buttons.has(aid)) this.buttonWait.delete(aid);
    }
  }

  protected override drawOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    if (this.editMode) this.drawLifted(ctx);
    else this.drawButtons(ctx, now);
    if (!this.editMode && !this.party) this.drawPetButtons(ctx, now);
    if (!this.editMode) this.touchChores();
  }

  protected override petScene(): Partial<PetScene> {
    return {
      went: (pet, to, speed, clip) => this.cb.onPetWalk({ owner: this.localAid, id: pet.id, speed, move: { curX: pet.px, curY: pet.py, targetX: to.px, targetY: to.py, dir: pet.dir, action: clip } }),
      posed: (pet, clip) => this.cb.onPetPose(pet.id, clip, pet.dir),
    };
  }

  protected override onRide(pet: PetLook, on: boolean): void {
    this.cb.onRide(pet.id, on);
  }

  protected override onPetTap(pet: PetLook): void {
    this.cb.onPetTap(pet.id);
  }

  protected override onRideBlocked(pet: PetLook): void {
    this.cb.onRideBlocked(pet.id);
  }

  /** In a party each game leads its own player's pets and tells the others [S] `_AddPetsToThisRoom` 0x1fbfb5c. */
  private putPartyPet(p: PartyPetInfo): void {
    if (this.actors.has(p.ownerAid)) this.pets.put({ id: p.petId, owner: p.ownerAid, code: p.code, riding: p.riding, rideable: p.rideable, at: p.at, led: p.ownerAid !== this.localAid });
  }

  movePet(p: PartyPetMove): void {
    this.pets.led(p.owner, p.id, p.move.action, { to: { px: p.move.targetX, py: p.move.targetY }, speed: p.speed });
  }

  posePet(owner: string, id: string, clip: number, dir: number): void {
    this.pets.led(owner, id, clip, undefined, dir);
  }

  ridePet(owner: string, id: string, on: boolean): void {
    this.pets.ride(owner, id, on);
  }

  syncPartyRoster(
    members: Array<{ aid: string; name: string; badgeIcon: string; appearance: AvatarAppearance; move: PartyMoveState }>,
    pets: PartyPetInfo[],
  ): void {
    this.dropHost();
    this.party = true;
    this.pets.only(() => false);
    const keep = new Set([this.localAid, ...members.map((m) => m.aid)]);
    for (const aid of [...this.actors.keys()]) if (!keep.has(aid)) this.actors.delete(aid);
    for (const m of members) {
      const at = { px: m.move.curX, py: m.move.curY };
      if (m.aid === this.localAid) {
        const local = this.actors.get(m.aid);
        if (local) this.putActor(m.aid, local.name, local.appearance, at, true);
      } else {
        this.putActor(m.aid, m.name, m.appearance, at);
      }
      this.wear(m);
    }
    for (const p of pets) this.putPartyPet(p);
  }

  upsertPartyMember(
    m: { aid: string; name: string; badgeIcon: string; appearance: AvatarAppearance; move: PartyMoveState },
    extraPets: PartyPetInfo[],
  ): void {
    if (m.aid !== this.localAid) {
      this.putActor(m.aid, m.name, m.appearance, { px: m.move.curX, py: m.move.curY }, true);
    }
    this.wear(m);
    for (const p of extraPets) this.putPartyPet(p);
  }

  private wear(m: { aid: string; badgeIcon: string }): void {
    const actor = this.actors.get(m.aid);
    if (actor) actor.badge = m.badgeIcon;
  }

  removePartyMember(aid: string): void {
    if (aid !== this.localAid) this.actors.delete(aid);
  }

  protected override get named(): boolean {
    return this.party;
  }

  clearRemoteMembers(): void {
    this.party = false;
    for (const aid of [...this.actors.keys()]) this.removePartyMember(aid);
  }

  moveRemoteMember(aid: string, move: PartyMoveState): void {
    this.moveActor(aid, { px: move.targetX, py: move.targetY });
  }

  protected override onSegment(from: IsoActor, to: WorldPoint, dir: Dir4): void {
    this.cb.onLocalWalk({ curX: from.px, curY: from.py, targetX: to.px, targetY: to.py, dir, action: 1 });
  }

  protected override onActorTap(actor: IsoActor): void {
    this.cb.onActorTap(actor);
  }

  protected override onGroundTap(): boolean {
    if (this.editMode) this.cb.onEditTouch();
    return this.editMode;
  }

  protected override objectTap(o: PlacedObject): (() => void) | undefined {
    if (this.editMode) return undefined;
    const chore = this.choreAt(o);
    const baseTap = chore && chore.waiting === undefined ? () => this.doChore(chore, o as RoomObject) : super.objectTap(o);
    if (isRoomVoiceItem(o.code)) {
      const base = itemAssetBasePath(o.code);
      return () => {
        if (base) void soundEngine.playVoiceUrl(`${base}/INTER_SOUND.ogg`);
        baseTap?.();
      };
    }
    return baseTap;
  }

  protected override objects(): Iterable<PlacedObject> {
    return this.items;
  }

  /** The furniture with everything that stands on it. */
  private everything(list = this.items): RoomObject[] {
    return list.flatMap((o) => [o, ...this.everything(o.over)]);
  }

  protected override usable(category: number): PlacedObject[] {
    return this.everything().filter((o) => this.sprites.get(o.code, o.dir)?.info.category === category);
  }

  protected override drawOnTop(ctx: CanvasRenderingContext2D, o: PlacedObject, s: InteriorSprite): void {
    for (const child of (o as RoomObject).over ?? []) {
      child.lift = (o.lift ?? 0) + s.info.top;
      const sprite = this.sprites.get(child.code, child.dir);
      if (sprite) this.drawSprite(ctx, sprite, child);
    }
  }

  protected override onObjectDrawn(o: PlacedObject, x: number, y: number, w: number, h: number, solid?: (x: number, y: number) => boolean): void {
    if (!this.editMode) return;
    const { seq } = (o as RoomObject).placed;
    this.addHitBox(x, y, w, h, () => undefined, seq === this.selectedSeq ? undefined : solid, (px, py) => this.hold(seq, px, py));
  }

  // ---- Room Deco ----

  /**
   * The first touch takes a thing in hand and moves nothing, the camera neither; the next one drags it [S]
   * `NaMyRoomMapLayer::ccTouchesBegan` 0x21d51b0. Let go outside the room it goes back (`TouchEnd` 0x29fc1d0).
   */
  private hold(seq: string, x: number, y: number): Hold {
    const l = this.layout!;
    const p = placed(l, seq);
    if (!p || seq !== this.selectedSeq) {
      this.cb.onEditSelect(seq);
      return { move: () => undefined, end: () => undefined };
    }
    const start = this.toWorld(x, y);
    const at = anchor(l, p, this.infoOf);
    let moved = false;
    let ticked = 0;
    return {
      move: (nx, ny) => {
        if (!moved && Math.hypot(nx - x, ny - y) <= 8) return;
        moved = true;
        const to = this.toWorld(nx, ny);
        const was = `${p.x},${p.y},${p.z},${p.on},${p.direction}`;
        moveTo(l, p, { px: at.px + to.px - start.px, py: at.py + to.py - start.py }, this.infoOf);
        if (was === `${p.x},${p.y},${p.z},${p.on},${p.direction}`) return;
        if (performance.now() - ticked > 100) {
          ticked = performance.now();
          soundEngine.playSfx('cell');
        }
        this.rebuild();
      },
      end: () => {
        if (moved && fit(l, p, this.infoOf).outside) this.cb.onEdit('outside');
      },
    };
  }

  /** The thing in hand over its coloured cells, with the ring of buttons (`RoomEdit_controller.plist`). */
  private drawLifted(ctx: CanvasRenderingContext2D): void {
    const o = this.lifted;
    const l = this.layout;
    if (!o || !l) return;
    const p = o.placed;
    const sprite = this.sprites.get(o.code, o.dir);
    const at = spot(l, p, this.infoOf);
    const state = fit(l, p, this.infoOf);
    const base = placed(l, p.on);
    const under = base && spot(l, base, this.infoOf);
    for (const c of state.cells) {
      ctx.fillStyle = !c.ok ? TAKEN : base ? ON_TOP : FREE;
      ctx.beginPath();
      if (p.layer === 'wall') this.wallPath(ctx, onRight(p), c.x, c.y);
      else this.tilePath(ctx, (under?.x ?? 0) + c.x, (under?.y ?? 0) + c.y, at.lift);
      ctx.fill();
    }
    const [tx, ty] = [at.x, at.y];
    Object.assign(o, { tx, ty, lift: at.lift });
    if (sprite && p.layer === 'wall') this.drawWallItem(ctx, sprite, o, false);
    else if (sprite) this.drawSprite(ctx, sprite, o);

    const info = sprite?.info ?? null;
    const first = anchor(l, p, this.infoOf);
    const [sx, sy] = [info?.sizeX ?? 1, info?.sizeY ?? 1];
    // Its middle lies on the thing, a quarter of the way up [S] `UpdateControllerPos` 0x20e5ee4.
    const middle =
      p.layer === 'wall'
        ? { px: first.px + (onRight(p) ? 20 : -20) * (sx - 1), py: first.py - 10 * (sx - 1) + (WALL_ROW / 2) * (sy - 1) }
        : { px: first.px + (o.dir % 2 ? 20 : -20) * (sx - sy), py: first.py - 10 * (sx + sy - 2) + (info?.height ?? 0) / 4 };
    const c = this.toScreen(middle.px, middle.py);
    const { name, r } = ringSize(p, info);
    const size = Math.max(2 * this.scale, 0.78 * this.pt); // to one of its points; never too small for a finger
    const image = (file: string, x: number, y: number) => {
      const img = uiImage(file);
      if (img) ctx.drawImage(img, c.x + x * size - (img.naturalWidth * size) / 4, c.y + y * size - (img.naturalHeight * size) / 4, (img.naturalWidth * size) / 2, (img.naturalHeight * size) / 2);
    };
    image(`myroom_edit_deco_${name}_circle_on`, 0, 0);
    const out = r - 15;
    const button = (file: string, x: number, y: number, hit: () => void, hold?: (px: number, py: number) => Hold) => {
      image(file, x * out, y * out - 1);
      this.addHitBox(c.x + (x * out - 29) * size, c.y + (y * out - 29) * size, 58 * size, 58 * size, hit, undefined, hold);
    };
    const turns = canTurn(p, this.infoOf);
    button(state.ok ? 'common_deco_small_check_red' : 'common_deco_small_check_gray', 1, 0, () => state.ok && this.cb.onEdit('done'));
    button(turns ? 'myroom_edit_deco_rotate' : 'myroom_edit_deco_rotate_gray', 0, -1, () => turns && this.cb.onEdit('turn'));
    button('myroom_edit_deco_delete', -1, 0, () => this.cb.onEdit('store'));
    button('myroom_edit_deco_move', 0, 1, () => undefined, (px, py) => this.hold(p.seq, px, py));
  }

  private tilePath(ctx: CanvasRenderingContext2D, tx: number, ty: number, lift = 0): void {
    const m = this.tilePx(tx, ty);
    [[0, 20], [40, 0], [0, -20], [-40, 0]].forEach(([x, y], i) => {
      const p = this.toScreen(m.px + x, m.py + lift + y);
      if (i) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
    });
    ctx.closePath();
  }

  private wallPath(ctx: CanvasRenderingContext2D, right: boolean, at: number, row: number): void {
    const m = wallCell(this.mapSize, right, at, row);
    const drop = right ? -10 : 10;
    [[-20, WALL_ROW / 2 - drop], [20, WALL_ROW / 2 + drop], [20, drop - WALL_ROW / 2], [-20, -drop - WALL_ROW / 2]].forEach(([x, y], i) => {
      const p = this.toScreen(m.px + x, m.py + y);
      if (i) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
    });
    ctx.closePath();
  }

  // ---- surfaces ----

  /** A texture of the floor or wallpaper item; null until loaded or when absent. */
  private surface(cd: string, file: string): HTMLImageElement | null {
    const base = itemAssetBasePath(cd);
    if (!base) return null;
    const url = resolveAssetUrl(`${base}/${file}`, this.cdnHost);
    const hit = this.surfaces.get(url);
    if (hit === undefined) {
      this.surfaces.set(url, null);
      void this.cache
        .fetchBuffer(url)
        .then(decodePng)
        .then((img) => this.surfaces.set(url, img))
        .catch(() => undefined);
    }
    return hit ?? null;
  }

  protected override atlasImage(): HTMLImageElement | null {
    return this.layout ? this.surface(this.layout.floor.cd, 'tile_1.png') : null;
  }

  protected override cell(tx: number, ty: number): number {
    const atlas = this.atlasImage();
    if (!atlas) return -1;
    return floorCell(tx, ty, Math.round(atlas.naturalWidth / 84) * Math.max(1, Math.round(atlas.naturalHeight / 42)));
  }

  protected fallbackTile(tx: number, ty: number): string | null {
    return (tx + ty) % 2 ? '#f7e1c8' : '#fcecd9';
  }

  private corner(): WorldPoint {
    return roomCorner(this.mapSize);
  }

  /** Repeating strip count (1..3) of a wallpaper item [S] `CInObjectWallComposite::AddInSprite` 0x29e2700. */
  private wallStripCount(cd: string): number {
    const base = itemAssetBasePath(cd);
    if (!base) return 1;
    const url = resolveAssetUrl(`${base}/1409_iteminfo.artsitem`, this.cdnHost);
    const hit = this.wallCounts.get(url);
    if (hit === undefined) {
      this.wallCounts.set(url, 1);
      void this.cache
        .fetchBuffer(url)
        .then((buf) => {
          const info = parseInteriorInfo(new TextDecoder().decode(buf), 14);
          if (info) this.wallCounts.set(url, info.wallStrips);
        })
        .catch(() => undefined);
    }
    return hit ?? 1;
  }

  protected drawBackdrop(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = this.capturingThumb ? ROOM_PRESET_BG : '#f3ece4';
    ctx.fillRect(0, 0, this.width, this.height);
    if (!this.layout) return;
    const v = this.corner();
    const run = 40 * this.mapSize;
    const count = this.wallStripCount(this.layout.wall.cd);
    for (const side of [-1, 1] as const) {
      const prefix = side < 0 ? 'wall_l' : 'wall_r';
      const imgs = Array.from({ length: count }, (_, i) => this.surface(this.layout!.wall.cd, `${prefix}_${i + 1}.png`));
      const first = imgs[0];
      const a = this.toScreen(v.px, v.py);
      const b = this.toScreen(v.px + side * run, v.py - run / 2);
      const h = WALL_HEIGHT * this.scale;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x, b.y - h);
      ctx.lineTo(a.x, a.y - h);
      ctx.closePath();
      ctx.fillStyle = side < 0 ? '#ffeef2' : '#fff5f8';
      ctx.fill();
      if (first && first.naturalWidth > 0) {
        // Strips cycle 1..count outward from the back corner (`CInObjectWallCompositeVer15::AddInSprite` 0x29ff4c0).
        const w = first.naturalWidth;
        ctx.clip();
        for (let k = 0; k * w < run; k++) {
          const strip = imgs[k % count] ?? first;
          const p = this.toScreen(side < 0 ? v.px - w * (k + 1) : v.px + w * k, v.py - (w / 2) * (k + 1));
          const dh = strip.naturalHeight * this.scale;
          ctx.drawImage(strip, p.x - 0.5, p.y - dh, w * this.scale + 1, dh);
        }
      }
      ctx.restore();
    }
  }

  protected override drawUnderlay(ctx: CanvasRenderingContext2D): void {
    // The cells of the floor or the walls, for the thing in hand [S] `AddGridLayer` 0x29faeac.
    if (this.editMode && this.lifted && !this.capturingThumb) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const n = this.mapSize;
      if (this.lifted.placed.layer === 'wall') {
        for (let at = 0; at < n; at++) for (let row = 0; row < WALL_ROWS; row++) for (const right of [true, false]) this.wallPath(ctx, right, at, row);
      } else for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) this.tilePath(ctx, x, y);
      ctx.stroke();
    }
    for (const o of this.wallItems) {
      const door = isDoor(o) && !this.editMode;
      const open = door ? this.sprites.get(o.code, o.dir, 1) : null; // loaded before it is needed
      const sprite = (o === this.openDoor && open) || this.sprites.get(o.code, o.dir);
      if (sprite) this.drawWallItem(ctx, sprite, o, door);
    }
  }

  /** The door opens with its sound while the avatar goes there, and the Garden follows (`NaMyRoomBaseScene::MsgProc` 0x22835a8). */
  private leaveBy(o: RoomObject, foot: WorldPoint): void {
    const inside = this.pxTile(foot.px, foot.py);
    const clamp = (v: number) => Math.max(0, Math.min(this.mapSize - 1, Math.round(v)));
    this.openDoor = o;
    soundEngine.playSfx('door');
    this.openOnTheWay(this.tilePx(clamp(inside.tx), clamp(inside.ty)), { px: foot.px, py: foot.py + 100 }, () => this.cb.onDoor());
  }

  private drawWallItem(ctx: CanvasRenderingContext2D, { info, layers }: InteriorSprite, o: RoomObject, door: boolean): void {
    const at = wallOrigin(this.corner(), o, o.placed.z ?? 3, info.sizeX, info.sizeY);
    for (const { img, flip, layer } of layers) {
      // `CalculateImageOffsetForWallHandling` (0x29df8ec) takes 10 px back off every stored x offset.
      const p = this.toScreen(
        at.left - 10 + info.offsets[layer * 8 + o.dir],
        at.bottom - 1 + info.offsets[layer * 8 + 4 + o.dir],
      );
      const w = img.naturalWidth * this.scale;
      const h = img.naturalHeight * this.scale;
      this.blit(ctx, img, flip, p.x, p.y - h, w, h);
      const drawn: DrawnLayer = { img, flip, x: p.x, y: p.y - h, w, h };
      if (layer === 0) this.onObjectDrawn(o, p.x, p.y - h, w, h, (x, y) => opaqueNear(drawn, x, y));
      if (door && layer === 0) {
        const foot = this.toWorld(p.x + w / 2, p.y);
        this.addHitBox(p.x, p.y - h, w, h, () => this.leaveBy(o, foot));
      }
    }
  }
}
