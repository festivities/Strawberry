import type { AvatarAppearance } from '../avatar/avatarRenderer';
import {
  NPC_FISH_SPOT,
  NPC_FOOTPRINTS,
  NPC_HOUSE,
  NPC_MAILBOX,
  NPC_WARP_STONE,
  type GardenNpc,
} from '../net/gardenWs';
import { soundEngine } from '../audio/soundEngine';
import { anInterp } from '../avatar/aniproj';
import { EffectSet } from '../avatar/effects';
import { animationUrl } from '../net/versions';
import { isPhone } from '../ui/dom';
import { GatherGame, PondGame, type SceneGame } from './gatherGame';
import { interiorCorner, interiorFootprint } from './interior';
import { aniButtonSqueeze, IsoView, type IsoActor, type PlacedObject } from './isoView';
import type { MapPackObject } from './mworldpack';
import { GARDEN_GRID_N, gardenPxToTile, gardenTileToPx, nativeScale, tileKey, type TileCoord, type WorldPoint } from './iso';
import { Wallpaper } from './wallpaper';

export type GardenNpcKind = 'house' | 'mailbox' | 'warp' | 'footprints' | 'essence' | 'ore' | 'fish' | 'hole' | 'bench' | 'circle' | 'workshop' | 'events' | 'bell' | 'music' | 'decor';

export interface GardenNpcLabel {
  kind: GardenNpcKind;
  title: string;
  /** Original icon of what is gathered here. */
  icon?: string;
  actionType?: number;
}

export function classifyGardenNpc(npc: GardenNpc): GardenNpcLabel {
  switch (npc.npcIndex) {
    case NPC_HOUSE:
      return { kind: 'house', title: 'My Room' };
    case NPC_MAILBOX:
      return { kind: 'mailbox', title: 'Mailbox' };
    case NPC_WARP_STONE:
      return { kind: 'warp', title: 'Warp Stone' };
    case NPC_FOOTPRINTS:
      return { kind: 'footprints', title: 'Footprints' };
    case 0x3020004:
      return { kind: 'hole', title: 'Warp Hole' };
    case 0x3020006:
      return { kind: 'bench', title: 'Bench' };
    case 0x3020007:
      return { kind: 'circle', title: 'Circle' };
    case 0x3020008:
      return { kind: 'workshop', title: 'Atelier' };
    case 0x3020009:
      return { kind: 'events', title: 'Event' };
    case 0x302000d:
      return { kind: 'bell', title: 'Neighbor Call' };
    case 0x3020010:
      return { kind: 'music', title: '' }; // a tap does nothing: `NaGardenInNpcMusicPlayer` keeps the empty reaction [S]
  }
  if (npc.npcIndex === NPC_FISH_SPOT || npc.serial === 103 || npc.serial >= 120) {
    return { kind: 'fish', title: 'Fishing', icon: animationUrl('world_icon/fish_icon_fish.png'), actionType: 40 };
  }
  if (npc.serial === 101 || npc.hostCode.startsWith('GUET') || npc.hostCode.startsWith('GUES')) {
    return { kind: 'essence', title: 'Drops', icon: '/garden01/items/item110000.png', actionType: 41 };
  }
  if (npc.serial === 102 || npc.hostCode.startsWith('GUOR')) {
    return { kind: 'ore', title: 'Mining', icon: '/garden01/items/item210000.png', actionType: 42 };
  }
  return { kind: 'decor', title: '' };
}

/** A button the operator put into the Garden; `icon` names a symbol, `<file>/<symbol>` or one of `icon_effect`. */
export interface GardenButton {
  icon: string;
  label: string;
  linkType: string;
  detail: string;
  /** `[S]` `NaGardenEventManager::InitEventInfo` 0x1f84580: `home_icon` uses right slots `R01..R04`, birthday uses left `01..05`. */
  side?: 'left' | 'right';
}

export interface GardenRendererCallbacks {
  onButton: (button: GardenButton) => void;
  onNpcTap: (npc: GardenNpc, label: GardenNpcLabel) => void;
  onActorTap: (actor: IsoActor) => void;
  /** A tap on somebody else's pet. */
  onPetTap: (petId: string) => void;
  /** The owner's Footprint Pad picture failed to fetch or decode, so the controller can fall back. */
  onPadPhotoFailed?: (photo: string) => void;
}

interface NpcObject extends PlacedObject {
  npc: GardenNpc;
}

const FISH_MOVES = 12_000;
const FISH_REACH = 3; // the water tiles are 3 x 3

/** Stagger delay per column slot (`NaGardenEventManager::ShowEventAniButton` 0x1f862ec [S]: `150 * idx` ms). */
export const GARDEN_BUTTON_STAGGER_MS = 150;

/**
 * 1:1 `mainhome_button.aniproj` `button_00` (`dwTotalFrame=14`, `dwFrameTime=33` ms [S]):
 * - `elapsedMs < 0`: hidden (waiting for per-slot stagger delay), returns `null`.
 * - `0..297 ms` (frames 0..9): scale `0.1 → 1.1` with `eInterpolate=2` (`sin(t * π/2)`).
 * - `297..429 ms` (frames 9..13): scale `1.1 → 1.0` linear (`eInterpolate=0`).
 * - `>= 429 ms`: settles at `1.0`.
 */
export function gardenButtonEntranceScale(elapsedMs: number): number | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  if (elapsedMs < 297) return anInterp(2, 0.1, 1.1, elapsedMs / 297);
  if (elapsedMs < 429) return anInterp(0, 1.1, 1.0, (elapsedMs - 297) / 132);
  return 1;
}

/**
 * Exact 1:1 `HomeNew_VisiterBalloon_count.plist` + `NaAniButton::AttachUnknownCount` (0x20c33bc) +
 * `arts::CImageNumber` (0x2b4ca98, 0x2b4d2f0, 0x2b60b68) layout in `@2x` HD pixels (`1 pt = 2 px`):
 * `overlapPixel = 3.0 pt` (`6 px`), pill width `max(38, contentWidth + 10)`.
 */
export function visitorBalloonCountLayout(
  count: number,
  digitCellPx: number,
  plusPx: number,
): { text: string; plus: boolean; step: number; contentWidth: number; bgWidth: number } {
  const overlapPx = 6;
  const plus = count > 99 && plusPx > 0;
  const text = String(Math.min(Math.max(0, Math.floor(count)), 99));
  const step = digitCellPx - overlapPx;
  const contentWidth = text.length * step + (plus ? plusPx - overlapPx : 0) + overlapPx;
  const bgWidth = Math.max(38, contentWidth + 10);
  return { text, plus, step, contentWidth, bgWidth };
}

export class GardenRenderer extends IsoView {
  private readonly cb: GardenRendererCallbacks;
  private isOwner = true;
  private npcs: NpcObject[] = [];
  /** Fishing spots by the number of the map object they belong to; they are no objects of their own. */
  private fishSpots = new Map<number, GardenNpc>();
  /** Numbers of the water tiles a fish swims in now, and how many there are to be. */
  private fish = new Set<number>();
  private fishCount = 0;
  private fishMoveAt = 0;
  /** When the house's door began to open; 0 while it is shut. */
  private doorAt = 0;
  /** Whether essence and ore can be gathered; while they come back only their base is left. */
  private gatherable = true;
  private game: { play: SceneGame; at: { px: number; py: number; top: number }; zoom: number } | null = null;
  /** Where the float is, while the player fishes. */
  private floatAt: (() => WorldPoint) | null = null;
  private readonly gathering = new EffectSet(this.cache, () => this.cdnHost, 'ncraft_effect.aniproj', 'ncraft_effect/');
  private readonly wallpaper = new Wallpaper(this.cache, () => this.cdnHost);
  private buttons: GardenButton[] = [];
  private buttonEntranceState: 'idle' | 'armed' | 'waiting' | 'playing' = 'idle';
  private buttonEntranceStart = 0;
  private buttonSoundsPlayed = new Set<string>();
  private readonly icons = new EffectSet(this.cache, () => this.cdnHost, 'icon_effect.aniproj', 'icon_effect/');
  private pad: { count: number; photo: string } | null = null;
  /** Whose picture the owner's bubble holds; without one it keeps its blank face. */
  private photo = '';
  private padTouchedAt = -Infinity;
  /** Where the bubble's foot stands on the screen in this frame. */
  private padAt: { x: number; y: number; npc: GardenNpc } | null = null;
  /** [S] `NaGardenInNpcMailBox::SetExistPost` (0x1f46d60): unread mail indicator (`icon_effect/23_n_icon`) in own Garden. */
  private mailboxNew = false;
  private mailTouchedAt = -Infinity;
  private mailAt: { x: number; y: number; npc: GardenNpc } | null = null;
  private stamp: { owner: string; start: number } | null = null;
  private readonly count = new Map<string, HTMLImageElement>();
  private readonly buttonArt = new Map<string, EffectSet>();

  constructor(canvas: HTMLCanvasElement, cb: GardenRendererCallbacks) {
    super(canvas);
    this.cb = cb;
    this.mapSize = GARDEN_GRID_N;
  }

  /** Parts tried on in the editor: placed item code to the one shown instead. */
  private swap: ReadonlyMap<string, string> = new Map();

  preview(swap: ReadonlyMap<string, string>): void {
    this.swap = swap;
    this.npcs = this.npcs.map((o) => (o.npc ? { ...o, code: swap.get(o.npc.hostCode) ?? o.npc.hostCode } : o));
  }

  setContext(isOwner: boolean, mapStem: string, npcs: GardenNpc[]): void {
    this.isOwner = isOwner;
    const fish = (npc: GardenNpc) => classifyGardenNpc(npc).kind === 'fish';
    this.fishSpots = new Map(npcs.filter(fish).map((npc) => [npc.hostIdx, npc]));
    this.npcs = npcs.filter((npc) => !fish(npc)).map((npc) => {
      const t = gardenPxToTile(npc.px, npc.py);
      return { npc, code: this.swap.get(npc.hostCode) ?? npc.hostCode, tx: Math.round(t.tx), ty: Math.round(t.ty), dir: npc.dir };
    });
    if (mapStem) void this.loadMap('garden', mapStem);
  }

  /** As many fish show as the player has tries left (`NaFishingGameManager::ResetFishingInfoData` 0x1f50f90). */
  setFish(count: number): void {
    this.fishCount = count;
  }

  setGatherable(on: boolean): void {
    this.gatherable = on;
  }

  /** Every 12 seconds each fish moves on to a water tile beside its own [S] `OnUpdateMoveFish` 0x1f88a08. */
  private moveFish(now: number): void {
    const water = this.mapObjects.filter(
      (o) => this.fishSpots.get(o.idx)?.hostCode === o.code && this.sprites.get(o.code, o.dir)?.info.plays.length,
    );
    const any = (from: MapPackObject[]) => from[Math.floor(Math.random() * from.length)];
    const free = (o: MapPackObject) => !this.fish.has(o.idx);
    if (now >= this.fishMoveAt) {
      this.fishMoveAt = now + FISH_MOVES;
      for (const at of water.filter((o) => !free(o))) {
        const next = any(water.filter((o) => free(o) && Math.hypot(o.tx - at.tx, o.ty - at.ty) <= FISH_REACH));
        if (!next) continue;
        this.fish.delete(at.idx);
        this.fish.add(next.idx);
      }
    }
    for (const idx of this.fish) if (this.fish.size > this.fishCount || !water.some((o) => o.idx === idx)) this.fish.delete(idx);
    while (this.fish.size < Math.min(this.fishCount, water.length)) this.fish.add(any(water.filter(free)).idx);
  }

  protected override inUse(o: PlacedObject): { start: number; once: boolean } | null {
    if (this.fish.has((o as MapPackObject).idx)) return { start: 0, once: false };
    const { npc } = o as Partial<NpcObject>;
    if (!npc) return null;
    // The crystals [S] `NaGardenInNpcOre`/`EssenceTree::PostLinkInteriorObject` 0x1f88410: this animation runs from the
    // start and stops only while they grow back (`SetObjectStatusByRegenTime` 0x1f4fc34).
    if (this.gatherable && ['ore', 'essence'].includes(classifyGardenNpc(npc).kind)) return { start: 0, once: false };
    return this.doorAt && npc.npcIndex === NPC_HOUSE ? { start: this.doorAt, once: true } : null;
  }

  setButtons(buttons: GardenButton[]): void {
    this.buttons = buttons;
    if (this.buttonEntranceState === 'waiting' && buttons.length > 0) {
      this.buttonEntranceState = 'playing';
      this.buttonEntranceStart = performance.now();
      this.buttonSoundsPlayed.clear();
    }
  }

  /** Holds Garden event buttons hidden until the scene curtain clears (`ShowEventAniButton` 0x1f862ec [S]). */
  armButtonEntrance(): void {
    this.buttonEntranceState = 'armed';
    this.buttonSoundsPlayed.clear();
  }

  /** Starts the staggered `mainhome_button/button_00` pop-in entrance for Garden event buttons. */
  startButtonEntrance(now = performance.now()): void {
    this.buttonSoundsPlayed.clear();
    if (this.buttons.length === 0) {
      this.buttonEntranceState = 'waiting';
      return;
    }
    this.buttonEntranceState = 'playing';
    this.buttonEntranceStart = now;
  }

  /** Shows or hides the 1:1 Mailbox NPC new-mail bubble (`NaGardenInNpcMailBox::SetExistPost` 0x1f46d60 [S]). */
  setMailboxNew(hasMail: boolean): void {
    this.mailboxNew = hasMail;
  }

  /**
   * Event columns of the own Garden (`HomeNew.plist` + `NaGardenEventManager::ShowEventAniButton` 0x1f862ec `[S]`):
   * `home_icon` rows (`posType=1`) stand in `L_BTN_POS_R01`..`R04` (`coordi=8`, x=34, y=99 + i*62);
   * left-side events like birthday (`posType=0`) stand in `L_BTN_POS_01`..`05` (`coordi=6`, x=34, y=138.5 + i*58).
   */
  private drawButtons(ctx: CanvasRenderingContext2D, now: number): void {
    if (!this.isOwner || this.buttons.length === 0) return;
    if (this.buttonEntranceState === 'armed' || this.buttonEntranceState === 'waiting') return;
    const phone = isPhone();
    const pt = phone
      ? Math.min(this.width / 320, this.height / 480)
      : Math.max(1.15, Math.min(this.width / 320, this.height / 480, 1.6));
    const hud = document.getElementById('sb-hud-top');
    const safeTop = hud ? parseFloat(getComputedStyle(hud).paddingTop) || 0 : 0;
    let leftIdx = 0;
    let rightIdx = 0;
    for (const b of this.buttons) {
      const [file, symbol] = b.icon.includes('/') ? b.icon.split('/') : ['icon_effect', b.icon];
      let art = this.buttonArt.get(file);
      if (!art) this.buttonArt.set(file, (art = new EffectSet(this.cache, () => this.cdnHost, `${file}.aniproj`, `${file}/`)));
      const isLeft = b.side === 'left';
      const idx = isLeft ? leftIdx++ : rightIdx++;
      let popScale = 1;
      if (this.buttonEntranceState === 'playing') {
        const elapsed = now - (this.buttonEntranceStart + idx * GARDEN_BUTTON_STAGGER_MS);
        const s = gardenButtonEntranceScale(elapsed);
        if (s === null) continue;
        popScale = s;
        const key = `${isLeft ? 'L' : 'R'}:${idx}`;
        if (!this.buttonSoundsPlayed.has(key)) {
          this.buttonSoundsPlayed.add(key);
          // [S] `NaGardenUILayer::OnPlanEventIconAnimation` (0x1f46044) & `OnPlanAnimation` (0x1f859e0): sound 0x45 (69 = `fx_av_move_6`).
          if (elapsed < 450) soundEngine.playClipSound(69);
        }
      }
      const x = isLeft ? 34 * pt : this.width - 34 * pt;
      const y = isLeft
        ? safeTop + (138.5 + idx * 58) * pt
        : phone
          ? safeTop + (99 + idx * 62) * pt
          : safeTop + 130 + (48 + idx * 62) * pt; // under NEWS and QUEST, which stand below the pills there
      ctx.save();
      ctx.translate(x, y);
      ctx.scale((pt / 2) * popScale, (pt / 2) * popScale);
      art.draw(ctx, symbol, now);
      ctx.restore();
      this.addHitBox(x - 28 * pt, y - 28 * pt, 56 * pt, 56 * pt, () => this.cb.onButton(b));
    }
  }

  /**
   * What stands over the Footprint Pad [S] `NaGardenInNpcFootSteps::ShowAnimationButton` 0x1f4961c: a foot for a visitor
   * (`count` 0), the newest visitor's picture and the number of new Footprints for the owner, or nothing.
   */
  setPad(pad: { count: number; photo: string } | null): void {
    const want = pad?.count ? pad.photo : '';
    if (!want) {
      if (this.photo || pad?.count) {
        this.photo = '';
        this.icons.clear('foot_stamp_node.png');
      }
    } else if (want !== this.photo) {
      this.photo = want;
      void this.icons
        .replace('foot_stamp_node.png', want, 90, { headCrop: want.includes('/cherry/avatar/') })
        .then((ok) => {
          if (!ok && this.photo === want) {
            this.photo = '';
            this.cb.onPadPhotoFailed?.(want);
          }
        });
    }
    this.pad = pad;
  }

  /** Footprints were left [S] `PlayFootStampSuccessAction` 0x1f488a0: a mark over the owner, and the player jumps. */
  stamped(owner: string): void {
    this.stamp = { owner, start: performance.now() };
    this.playAction(this.localAid, 16);
    this.notice('glad');
  }

  private countArt(name: string): HTMLImageElement {
    let img = this.count.get(name);
    if (!img) {
      this.count.set(name, (img = new Image()));
      img.src = `/ui_assets/UIImage_hd/homenew_visiterballoon_${name}.png`;
    }
    return img;
  }

  /**
   * 40 points wide whatever the zoom, anchored to `info.icon[dir]` of the NPC's own object (`CInObject::AddChild` 0x29e1150):
   * - Footprint Pad (`NPC_FOOTPRINTS`): `61_footstamp_visitor_r` / `60_footstamp_r` (`0x1f4961c [S]`).
   * - Mailbox NPC (`NPC_MAILBOX`, own Garden with unread mail): `23_n_icon` (`NaGardenInNpcMailBox` `0x1ed7638` -> type `501` `0x20c4914 [S]`).
   */
  protected override drawAbove(ctx: CanvasRenderingContext2D, o: PlacedObject, now: number): void {
    if (this.game) return;
    const { npc } = o as Partial<NpcObject>;
    const info = this.sprites.get(o.code, o.dir)?.info;
    if (!npc || !info) return;
    const showPad = npc.npcIndex === NPC_FOOTPRINTS && this.pad !== null;
    const showMail = npc.npcIndex === NPC_MAILBOX && this.isOwner && this.mailboxNew;
    if (!showPad && !showMail) return;
    const c = this.tilePx(o.tx, o.ty);
    const corner = interiorCorner(info, c.px, c.py);
    const tiles = info.sizeX + info.sizeY;
    const at = info.icon?.[o.dir] ?? { x: tiles * 20 + 10, y: tiles * 20 + 10 + info.height };
    const p = this.toScreen(corner.left + at.x, corner.bottom + at.y);
    const { pt } = this;
    const squeeze = aniButtonSqueeze(now - (showPad ? this.padTouchedAt : this.mailTouchedAt));
    ctx.save();
    ctx.translate(p.x, p.y - 20 * pt);
    ctx.scale(pt / 2, pt / 2);
    ctx.save();
    ctx.scale(squeeze, squeeze);
    if (showPad) {
      this.icons.draw(ctx, this.pad!.count ? '61_footstamp_visitor_r' : '60_footstamp_r', now);
    } else {
      this.icons.draw(ctx, '23_n_icon', now);
    }
    ctx.restore();
    if (showPad && this.pad!.count) this.drawCount(ctx, this.pad!.count);
    ctx.restore();
    if (showPad) this.padAt = { ...p, npc };
    else this.mailAt = { ...p, npc };
  }

  /** A touch reaches object bubbles also through whoever stands before them: `NaAniButton` is a touch layer of its own [S] 0x20c3ca0. */
  private touchAbove(): void {
    const { padAt, mailAt, pt } = this;
    this.padAt = null;
    this.mailAt = null;
    if (padAt) {
      this.addHitBox(padAt.x - 20 * pt, padAt.y - 40 * pt, 40 * pt, 40 * pt, () => {
        this.padTouchedAt = performance.now();
        this.use(padAt.npc);
      });
    }
    if (mailAt) {
      this.addHitBox(mailAt.x - 20 * pt, mailAt.y - 40 * pt, 40 * pt, 40 * pt, () => {
        this.mailTouchedAt = performance.now();
        this.use(mailAt.npc);
      });
    }
  }

  /** `HomeNew_VisiterBalloon_count.plist`, up to 99+; overlapPixel = 3.0 pt (6 px @2x) [S] `AttachUnknownCount` 0x20c33bc. */
  private drawCount(ctx: CanvasRenderingContext2D, count: number): void {
    const [bg, digits, plus] = ['numbg', 'num', 'numplus'].map((n) => this.countArt(n));
    if (!bg.naturalWidth || !digits.naturalWidth) return;
    const one = digits.naturalWidth / 10;
    const { text, plus: showPlus, step, contentWidth, bgWidth: w } = visitorBalloonCountLayout(
      count,
      one,
      plus.naturalWidth,
    );
    const [left, top] = [10, -10 - 32];
    if (w <= 38) {
      ctx.drawImage(bg, left, top, 38, 32);
    } else {
      // Its two halves stay round while the middle grows.
      ctx.drawImage(bg, 0, 0, 19, 32, left, top, 19, 32);
      ctx.drawImage(bg, 18, 0, 2, 32, left + 19, top, w - 38, 32);
      ctx.drawImage(bg, 19, 0, 19, 32, left + w - 19, top, 19, 32);
    }
    let x = left + (w - contentWidth) / 2;
    for (const d of text) {
      ctx.drawImage(digits, Number(d) * one, 0, one, 32, x, top, one, 32);
      x += step;
    }
    if (showPlus) ctx.drawImage(plus, x, top);
  }

  setLocalActor(aid: string, name: string, appearance: AvatarAppearance, tx: number, ty: number): void {
    this.localAid = aid;
    this.focus(this.putActor(aid, name, appearance, gardenTileToPx(tx, ty), true));
  }

  /** The pet that follows a player. */
  setPetOf(aid: string, pet: { petId: string; skinCode: string } | null): void {
    this.setPet(aid, pet ? { id: pet.petId, code: pet.skinCode } : null);
  }

  syncRemoteActors(
    remotes: Array<{ aid: string; name: string; appearance: AvatarAppearance; px: number; py: number }>,
  ): void {
    const keep = new Set([this.localAid, ...remotes.map((r) => r.aid)]);
    if (keep.has(this.host)) this.dropHost(); // here in person
    for (const aid of [...this.actors.keys()]) if (!keep.has(aid) && aid !== this.host) this.actors.delete(aid);
    for (const r of remotes) if (r.aid !== this.localAid) this.putActor(r.aid, r.name, r.appearance, r);
  }

  private host = '';

  /**
   * The owner of a visited Garden nobody else is in, acting by themselves [S] `NaGardenEnterConnector::SetAvatarList` 0x1fc5a08,
   * `NaGardenActorManager::AddAIOwnerPlayer` 0x1f479f0: where owners start, with a greeting.
   */
  setHost(aid: string, name: string, appearance: AvatarAppearance): void {
    if (this.actors.has(aid)) return;
    const { tx, ty } = this.freeTile({ tx: 30, ty: 39 });
    this.putActor(aid, name, appearance, gardenTileToPx(tx, ty), true);
    this.host = aid;
    this.enliven(aid, 'garden');
    this.notice('arrive');
  }

  hasHost(aid: string): boolean {
    return this.host === aid;
  }

  dropHost(): void {
    if (this.host) this.actors.delete(this.host);
    this.host = '';
  }

  /** The chief butler does the same in one's own Garden (`AddButler` 0x1fc465c). */
  setButler(aid: string): void {
    if (this.isOwner && this.actors.has(aid)) this.enliven(aid, 'butler');
  }

  /** Where the player goes to fish, dig or gather; whoever is there comes along [S] `MoveAIOwnerPlayer` 0x1f96c6c. */
  private toward: { kind: string; o: PlacedObject } | null = null;

  protected override onHeroWalk(end: WorldPoint): void {
    const { toward } = this;
    if (!toward) return this.notice('elsewhere');
    const hero = this.pxTile(end.px, end.py);
    const npc = [...this.actors.values()].find((a) => this.isNpc(a.aid));
    if (!npc) return;
    const at = this.pxTile(npc.px, npc.py);
    if (toward.kind === 'fish') {
      // Three tiles from the player, on the side they come from.
      const side = [Math.sign(Math.round(at.tx - hero.tx)), Math.sign(Math.round(at.ty - hero.ty))];
      return this.notice('come', this.tileAt(this.freeTile({ tx: hero.tx + 3 * side[0], ty: hero.ty + 3 * side[1] }, npc)));
    }
    const info = this.sprites.get(toward.o.code, toward.o.dir)?.info;
    const f = info ? interiorFootprint(info, toward.o.dir) : { w: 1, h: 1 };
    const beside: TileCoord[] = [];
    for (let i = 0; i < f.w; i++) beside.push({ tx: toward.o.tx + i, ty: toward.o.ty - 1 }, { tx: toward.o.tx + i, ty: toward.o.ty + f.h });
    for (let i = 0; i < f.h; i++) beside.push({ tx: toward.o.tx - 1, ty: toward.o.ty + i }, { tx: toward.o.tx + f.w, ty: toward.o.ty + i });
    const blocked = this.blockedNow();
    const spot = beside
      .filter((t) => !blocked.has(tileKey(t.tx, t.ty)) && Math.hypot(t.tx - hero.tx, t.ty - hero.ty) > 1)
      .sort((a, b) => Math.hypot(a.tx - at.tx, a.ty - at.ty) - Math.hypot(b.tx - at.tx, b.ty - at.ty))[0];
    this.notice('come', this.tileAt(spot ?? hero));
  }

  private tileAt(t: TileCoord): WorldPoint {
    return this.tilePx(t.tx, t.ty);
  }

  /** Tree and crystal only while there is something to gather. */
  protected override usable(category: number): PlacedObject[] {
    return (category === 94 || category === 95) && !this.gatherable ? [] : super.usable(category);
  }

  removeActor(aid: string): void {
    if (aid !== this.localAid && aid !== this.host) this.actors.delete(aid);
  }

  moveRemoteActor(aid: string, px: number, py: number): void {
    this.moveActor(aid, { px, py });
  }

  /** Walks next to a spot, then runs its action. */
  approach(npc: GardenNpc, done: () => void): void {
    const o = this.npcs.find((n) => n.npc.serial === npc.serial) ?? this.mapObjects.find((m) => this.fishSpots.get(m.idx)?.serial === npc.serial);
    // In front of the ore or tree on its right, so that the tool in the hand reaches it.
    const info = o && ['ore', 'essence'].includes(classifyGardenNpc(npc).kind) && this.sprites.get(o.code, o.dir)?.info;
    const { kind } = classifyGardenNpc(npc);
    this.toward = o && ['ore', 'essence', 'fish'].includes(kind) ? { kind, o } : null;
    this.walkTo(o && info ? this.tilePx(o.tx + info.sizeX, o.ty + 1) : { px: npc.px, py: npc.py - 40 }, done, o ? this.markOver(o) : npc);
    this.toward = null;
  }

  /**
   * The gathering games: the camera goes to the thing and every touch is the game's. Ore and tree at 1.5 times the size
   * in 0.4 s [S] `NaGardenTouchGameManager::SetCameraInfo` 0x1fc66b4, fishing halfway to the fish at 1.0 in 0.5 s
   * [S] `NaFishingGameManager::SetCameraFishingMode` 0x1f51cd4.
   */
  playGather(npc: GardenNpc, grade: number, item: number, patience: number, touch: () => Promise<boolean>, over: (won: boolean) => void): void {
    const { kind } = classifyGardenNpc(npc);
    const me = this.actors.get(this.localAid);
    const o: PlacedObject | undefined =
      kind === 'fish' ? this.mapObjects.find((m) => this.fishSpots.get(m.idx)?.serial === npc.serial) : this.npcs.find((n) => n.npc.serial === npc.serial);
    const info = o && this.sprites.get(o.code, o.dir)?.info;
    if (!o || !me || !info || (kind !== 'ore' && kind !== 'essence' && kind !== 'fish')) return over(false);
    const { zoom } = this; // what the camera goes back to
    const pose = (clip: string, once = false) => {
      me.pose = once ? null : { clip, start: performance.now(), audible: true };
      me.action = once ? { clip, start: performance.now() } : null;
    };
    const c = this.tilePx(o.tx, o.ty);
    const corner = interiorCorner(info, c.px, c.py);
    // The object's own box (`CInObjectStatic::CalculateImageSize` 0x29df794); rubbing one bar full takes ten times its sides.
    const tiles = info.sizeX + info.sizeY;
    const [w, h] = [tiles * 40 + 20, tiles * 20 + 10 + info.height];
    let game: SceneGame;
    let at: { px: number; py: number; top: number };
    if (kind === 'fish') {
      const float = this.tilePx(o.tx + (info.sizeX - 1) / 2, o.ty + (info.sizeY - 1) / 2);
      at = { ...float, top: float.py };
      me.dir = float.px >= me.px ? 0 : 3;
      for (const step of ['throw_1', 'throw_2', 'wait', 'fight', 'hit', 'hitting', 'success', 'like', 'fail', 'collect']) this.avatars.clipDuration(me.appearance.animal, `nfish_${step}`);
      if (item) this.avatars.showCatch(`/garden01/items/item${item}.png`);
      const pond = new PondGame(grade, this.gathering, { touch, pose, over });
      // It starts 20 behind the spot and moves onto it (`GetCastingStartPos` 0x1f50d40).
      const long = Math.hypot(float.px - me.px, float.py - me.py) || 1;
      game = pond;
      this.floatAt = () => ({ px: float.px + ((float.px - me.px) / long) * 20 * pond.flight, py: float.py + ((float.py - me.py) / long) * 20 * pond.flight });
      this.lookAt({ px: (me.px + float.px) / 2, py: (me.py + float.py) / 2 }, 1, 500);
    } else {
      at = { px: corner.left + w / 2, py: corner.bottom + h / 2, top: corner.bottom + h };
      me.dir = me.px > at.px ? 3 : 0;
      for (const step of ['act', 'surprise', 'like', 'fail']) this.avatars.clipDuration(me.appearance.animal, `${kind === 'ore' ? 'mining' : 'absorb'}_${step}`);
      game = new GatherGame(kind, grade + 1, patience, (w + h) * 10, this.gathering, { touch, pose, over });
      this.floatAt = null;
      this.lookAt(at, 1.5, 400);
    }
    this.game = { play: game, at, zoom };
    // [S] callers of `NaGardenActorManager::OnAIActionEvent` 0x1f296c0.
    if (kind !== 'fish') this.notice('watch', me);
    this.notice(kind, me);
    this.grab = (type, x, y) => game.pointer(type, x, y, this.scale / this.zoom);
  }

  /** The rays behind a won item, as long as its popup stands. */
  shine(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d')!;
    const start = performance.now();
    const frame = (now: number) => {
      if (!canvas.isConnected) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2 + 125); // its light stands 62.5 pt over its origin (ITEM and EFFECT of the layout)
      this.gathering.draw(ctx, '003_col_item_eff', now - start);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** The game is over: the avatar stands up straight and the camera comes back. */
  endGather(): void {
    const me = this.actors.get(this.localAid);
    if (!this.game) return;
    if (me) me.pose = me.action = null;
    this.lookAt(null, this.game.zoom, 400);
    this.game = this.grab = this.floatAt = null;
  }

  protected override allowRandomIdle(): boolean {
    return !this.game;
  }

  protected override objects(): Iterable<PlacedObject> {
    return this.npcs;
  }

  protected override isSolid(o: PlacedObject): boolean {
    return (o as Partial<NpcObject>).npc?.npcIndex !== NPC_FOOTPRINTS; // the pad is stepped on, so it lies under the avatar
  }

  protected override onPetTap(pet: { id: string }): void {
    this.cb.onPetTap(pet.id);
  }

  protected override onActorTap(actor: IsoActor): void {
    this.cb.onActorTap(actor);
  }

  protected fallbackTile(tx: number, ty: number): string | null {
    if (tx < 8 || tx > 52 || ty < 8 || ty > 52) return null;
    return (tx + ty) % 2 ? '#94d558' : '#a0df64';
  }

  protected drawBackdrop(ctx: CanvasRenderingContext2D): void {
    this.wallpaper.use(this.npcs.find((o) => o.code.startsWith('GUBP'))?.code ?? '');
    this.wallpaper.draw(ctx, this.width, this.height, nativeScale(this.width, this.height));
  }

  protected override drawOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    const { game } = this;
    if (game) {
      const float = this.floatAt?.();
      const p = this.toScreen(float?.px ?? game.at.px, float?.py ?? game.at.py);
      if (float) this.drawLine(ctx, this.actors.get(this.localAid), float);
      game.play.draw(ctx, this.width, this.height, now, { ...p, top: this.toScreen(0, game.at.top).y }, this.scale);
    } else {
      this.touchAbove();
      this.drawButtons(ctx, now);
    }
    const owner = this.stamp && this.actors.get(this.stamp.owner);
    if (this.stamp && owner) {
      const p = this.toScreen(owner.px, owner.py + 190);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      this.icons.draw(ctx, '62_foot_stamp_get_quest', now - this.stamp.start, false);
      ctx.restore();
    }
    this.moveFish(now);
  }

  protected override objectTap(o: PlacedObject): (() => void) | undefined {
    const spot = this.fishSpots.get((o as MapPackObject).idx);
    const npc = (o as NpcObject).npc ?? (spot?.hostCode === o.code ? spot : undefined);
    if (npc) return classifyGardenNpc(npc).title ? () => this.use(npc) : undefined;
    return super.objectTap(o);
  }

  /** The spot with a fish that is closest to `npc`; itself when there is none. */
  private withFish(npc: GardenNpc): GardenNpc {
    const far = (n: GardenNpc) => Math.hypot(n.px - npc.px, n.py - npc.py);
    return [...this.fish].map((idx) => this.fishSpots.get(idx)).filter((n) => n !== undefined).sort((a, b) => far(a) - far(b))[0] ?? npc;
  }

  /** Walks to a part of the Garden and does what it is there for. */
  use(spot: GardenNpc): void {
    const npc = classifyGardenNpc(spot).kind === 'fish' ? this.withFish(spot) : spot;
    const label = classifyGardenNpc(npc);
    const o = this.npcs.find((n) => n.npc.serial === npc.serial);
    const open = () => this.cb.onNpcTap(npc, label);
    if (label.kind === 'bench' && o) this.sitOn(o);
    else if (label.kind === 'warp' && o) this.useGem(o, { px: npc.px, py: npc.py - 40 }, open);
    else if (label.kind === 'house' && o) {
      // `NaGardenInNpcHouse::DoInteriorInteraction` 0x1f46838: the door and its sound, then the room.
      // The door is the house's second animation; the steps before it lie on the side it faces. `[I]` the exact tile.
      const c = this.tilePx(o.tx, o.ty);
      const info = this.sprites.get(o.code, o.dir)?.info;
      const door = info?.plays.find((a) => a.dir === o.dir);
      const corner = info && interiorCorner(info, c.px, c.py);
      const over = door && corner ? { px: corner.left + door.x, py: corner.bottom + door.y } : this.markOver(o);
      this.doorAt = performance.now();
      soundEngine.playSfx('door');
      this.openOnTheWay({ px: c.px + (o.dir === 0 ? 140 : -140), py: c.py - 250 }, over, open);
    } else if (o && (label.kind === 'circle' || label.kind === 'mailbox' || label.kind === 'bell')) {
      // `DoInteriorInteraction` 0x1edc0a0, 0x1f47024 and 0x1f4719c: a click, or the bell where it can be rung.
      if (label.kind !== 'bell') soundEngine.playSfx('click');
      else if (this.isOwner) soundEngine.playSfx('bell');
      this.openOnTheWay({ px: npc.px, py: npc.py - 40 }, this.markOver(o), open);
    } else this.approach(npc, open);
  }
}
