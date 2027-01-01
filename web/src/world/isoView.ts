import { AvatarEngine, ClipClock, type AvatarAppearance } from '../avatar/avatarRenderer';
import { ACTION_CLIPS } from '../avatar/colors';
import { AssetCache } from '../net/cache';
import { soundEngine } from '../audio/soundEngine';
import { EffectSet } from '../avatar/effects';
import { idToCode, itemAssetBasePath } from '../avatar/itemcode';
import { resolveAssetUrl } from '../net/urls';
import {
  InteriorSprites,
  decodePng,
  interiorFootprint,
  interiorCorner,
  interiorIcon,
  interiorOrigin,
  interiorSeat,
  type InteriorAni,
  type InteriorSprite,
} from './interior';
import {
  AVATAR_HEIGHT,
  AVATAR_SCALE,
  TILE_HALF_H,
  TILE_HALF_W,
  WALK_SPEED,
  depthSort,
  dir4,
  findTilePath,
  nativeScale,
  simplifyPath,
  squarePxToTile,
  squareTileToPx,
  tileKey,
  type Dir4,
  type TileBox,
  type TileCoord,
  type WorldPoint,
} from './iso';
import { NpcBrain, type NpcBody, type NpcKind, type Notice } from './npcBrain';
import { PetPack, type PetLook, type PetScene } from './petPack';
import { PetSprites } from './pets';
import { parseWorldPack, type MapPackObject, type WorldGround } from './mworldpack';

const UI = '/ui_assets/UIImage_hd/';
export const WORLD_FONT = "-apple-system, BlinkMacSystemFont, Roboto, 'Roboto Variable', sans-serif";

/** Ground objects (`CInObjectStatic::CalculateZOrder` types 15 and 17) always lie under everything else. */
const FLOOR_CATEGORIES = new Set([15, 17]);

interface SceneObject {
  o: PlacedObject;
  s: InteriorSprite;
}

const tileBox = (o: PlacedObject, s: InteriorSprite): TileBox => {
  const f = interiorFootprint(s.info, o.dir);
  return { x0: o.tx, y0: o.ty, x1: o.tx + f.w - 1, y1: o.ty + f.h - 1 };
};

/**
 * 1:1 `NaAniButton::ccTouchBegan` (0x20c3ca0 [S]) tap squeeze bounce curve:
 * 0 ms: 1.0 → 150 ms: 0.8 → 300 ms: 1.1 → 400 ms: 0.94 → 500 ms: 1.0.
 */
export function aniButtonSqueeze(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= 500) return 1;
  if (elapsedMs < 150) return 1 + ((0.8 - 1) * elapsedMs) / 150;
  if (elapsedMs < 300) return 0.8 + ((1.1 - 0.8) * (elapsedMs - 150)) / 150;
  if (elapsedMs < 400) return 1.1 + ((0.94 - 1.1) * (elapsedMs - 300)) / 100;
  return 0.94 + ((1 - 0.94) * (elapsedMs - 400)) / 100;
}

export interface AniButtonDrawOptions {
  /** Timestamp (`performance.now()`) when the button was tapped, for the 0.8→1.1→0.94→1.0 squeeze bounce. */
  touchedAt?: number;
  /**
   * 1:1 `NaAniButton::AttachLoadingAni` (0x20c3af0 [S]): draws `icon_effect/19_prograss` ON TOP OF the
   * still-visible underlying button (never replacing it) and disables touch while active.
   */
  loading?: { set: EffectSet; startedAt: number };
}

export interface IsoActor {
  aid: string;
  name: string;
  isLocal: boolean;
  px: number;
  py: number;
  dir: Dir4;
  appearance: AvatarAppearance;
  /** Address of the worn badge's picture, if any. */
  badge?: string;
  /** Since when others see it arrive. */
  came?: number;
  /** Straight segments still to walk. */
  route: WorldPoint[];
  /** World px a second instead of the walking pace. */
  speed?: number;
  onArrive?: () => void;
  bubble: { text: string; until: number; whisper: boolean } | null;
  /** Played once, then `then` if there is one. */
  action: { clip: string; start: number; then?: string; /** Since when its clip is waited for. */ asked?: number } | null;
  /** The end of the fishing pole on the screen, while there is one. */
  poleEnd?: { x: number; y: number } | null;
  /** So that not everybody blinks at once. */
  phase: number;
  /** A clip held until it is changed, such as fishing; the avatar does not walk meanwhile unless `cancelOnMove` is set. */
  pose?: {
    clip: string;
    start: number;
    /** Follows once the clip has played. */
    then?: string;
    /** With the clip's own sounds. */
    audible?: boolean;
    /** True for `away_sleep` / `away_sleep_idle` (states 10/11): wakes cleanly on walk, emote, sit, or ride. */
    cancelOnMove?: boolean;
    /** Since when `clip` has been waited on before advancing to `then`. */
    asked?: number;
  } | null;
  /** How far the sounds of `action` or `pose` have been played, in seconds. */
  heard?: { start: number; to: number };
  /** Sitting: where the avatar stands up again, and its chair. */
  seat?: { up: WorldPoint; on: PlacedObject };
  /** Tracks active clip identity and start timestamp so state changes restart at t = 0 (`ChangeAction` 0x29d055c). */
  anim?: ClipClock;
}

/** Whether two worn-item lists carry the exact same item codes in order. */
function sameItemCodes(a: readonly { code: string }[], b: readonly { code: string }[]): boolean {
  return a.length === b.length && a.every((it, i) => it.code === b[i].code);
}

export interface SyncActorAnimInput {
  mode: 'idle' | 'walk' | 'action' | 'pose' | 'ride' | 'ride_action';
  dir: Dir4;
  clipKey: string;
  now: number;
  explicitStart?: number;
  wasWalking: boolean;
  isLocal: boolean;
  phase: number;
}

/**
 * Computes `animationStart` for an `IsoActor` matching `AvActorManager::ChangeAction` (0x29d055c),
 * `AvActorManager::MoveStateAction` (0x29d2238), and `AvActor::MoveStop` (0x29d9320):
 * - Starting/stopping walking, changing direction while walking or idle, ending an emote/pose,
 *   mounting/dismounting, or finishing async load of a custom item action all restart at `now` (`t = 0`).
 * - Walking across collinear segments in the same `dir` keeps the current walk loop running.
 */
export function syncActorAnim(clock: ClipClock, input: SyncActorAnimInput): number {
  const key = `${input.mode}|${input.dir}|${input.clipKey}`;
  const forceRestart = input.wasWalking && input.mode !== 'walk';
  const initialOffset = !input.isLocal && input.mode === 'idle' && !input.clipKey.startsWith('item:') ? input.phase : 0;
  return clock.sync(key, input.now, input.explicitStart, forceRestart, initialOffset);
}

export interface PlacedObject {
  code: string;
  tx: number;
  ty: number;
  dir: number;
  /** World px it is raised by what it stands on. */
  lift?: number;
  /** Map pack object index (for stacked map child objects). */
  idx?: number;
}

/** A touch that moves something instead of the camera, from the moment the finger is down. */
export interface Hold {
  move: (x: number, y: number) => void;
  end: () => void;
}

interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  hit: () => void;
  /** Narrows the box to what is visible of it. */
  solid?: (x: number, y: number) => boolean;
  /** Takes hold of the thing at once; `hit` is not called then. */
  hold?: (x: number, y: number) => Hold;
}

const uiImages = new Map<string, HTMLImageElement>();

/** Original UI texture, or null until it has loaded (or when the operator serves none). */
export function uiImage(name: string): HTMLImageElement | null {
  let img = uiImages.get(name);
  if (!img) {
    img = new Image();
    img.src = `${UI}${name}.png`;
    uiImages.set(name, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Nine-slice draw of an @2x texture into CSS px. Insets are in texture px. */
export function nineSlice(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  inset: number,
): void {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const d = Math.min(inset / 2, w / 2, h / 2);
  const sx = [0, inset, iw - inset, iw];
  const sy = [0, inset, ih - inset, ih];
  const dx = [x, x + d, x + w - d, x + w];
  const dy = [y, y + d, y + h - d, y + h];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const dw = dx[i + 1] - dx[i];
      const dh = dy[j + 1] - dy[j];
      if (dw > 0 && dh > 0) {
        ctx.drawImage(img, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dw, dh);
      }
    }
  }
}

/** Milliseconds the avatar is seen setting off before a tapped thing opens its screen. */
const OPENS_AFTER = 500;

type Mark = WorldPoint & { start: number };

/** Clips with the line in the water: states 148 to 151, 155 and 158 in Squares, 442 to 446 and 453 in the Garden. */
const LINE_OUT = new Set(['fish_casting_2', 'fish_wait', 'fish_hit', 'fish_hiting', 'fish_strike', 'nfish_throw_2', 'nfish_wait', 'nfish_hit', 'nfish_hitting', 'nfish_surprise', 'nfish_fight']);

/** The kick: these wind up, and the swing is a clip of its own (states 126, 128 and 131 after 125, 127 and 130). */
/** Clips that are also drawn from behind; all others are seen from the front. */
const TURNED = /^(idle|away_|sit_|hello)/;
const sameThing = (a: PlacedObject | undefined, b: PlacedObject): boolean => a?.code === b.code && a.tx === b.tx && a.ty === b.ty;
const FOLLOW_UP: Readonly<Record<string, string>> = {
  w_pass_r: 'w_pass',
  w_shoot_r: 'w_shoot',
  w_s_shoot_r: 'w_s_shoot',
  away_situp: 'away_situp_idle',
};

/**
 * 1:1 hero random-idle interval and 18-state table [S]:
 * `AvAvatar::UpdateRandomIdle` (0x29ae4c0, `m_fRandomIdleTime + 40.0 < now`, `GetCustomAniState(3)`)
 * and `AvAvatar::StartRandomIdle` (0x29ae33c, `rand() % 18`, `jpt_29AE3E4`).
 * Only the hero avatar has bits `0x18` (`GetCustomAniState(3)` & `(4)`) set in `AvActorPool::CreateHero` (0x29a9a34).
 */
export const RANDOM_IDLE_INTERVAL_MS = 40_000;
export const RANDOM_IDLE_STATES: readonly number[] = [
  10, // away_sleep -> away_sleep_idle (loop until player moves/acts)
  12, // away_look
  13, // away_stretching
  14, // away_joy
  15, // away_sneeze
  53, // away_dance_01
  54, // away_dance_02
  55, // away_dance_03
  56, // away_dance_04
  57, // away_dance_05
  58, // away_situp -> away_situp_idle -> idle
  43, // away_wave
  44, // away_gym
  35, // idle_joy
  87, // idle_balloon
  88, // idle_newspaper
  105, // idle_soul
  116, // idle_paperplane
];

/**
 * 1:1 `AvAvatar::UpdateRandomIdle` (0x29ae4c0) 40-second heartbeat.
 * Advances every 40 s unconditionally (not reset on walk); if the hero is in plain `idle` (state 1) at that beat,
 * picks uniformly from `RANDOM_IDLE_STATES`. Large frame gaps (> 1 s past a beat, e.g. returning from Closet/Shops or
 * a backgrounded tab) resync phase without firing immediately on frame 1 (matching `AvActorPool::Update` ticking off-screen).
 */
export class RandomIdleClock {
  private lastTick: number | null = null;
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  step(now: number, isIdle: boolean): number | null {
    if (this.lastTick === null) {
      this.lastTick = now;
      return null;
    }
    const elapsed = now - this.lastTick;
    if (elapsed <= RANDOM_IDLE_INTERVAL_MS) return null;
    if (elapsed > RANDOM_IDLE_INTERVAL_MS + 1000) {
      this.lastTick = now - (elapsed % RANDOM_IDLE_INTERVAL_MS);
      return null;
    }
    this.lastTick = now;
    if (!isIdle) return null;
    return RANDOM_IDLE_STATES[Math.floor(this.random() * RANDOM_IDLE_STATES.length) % RANDOM_IDLE_STATES.length];
  }
}

/** Shared across live `IsoView` scenes to match the persistent singleton hero (`AvHero::GetHero` 0x29df588). */
const heroRandomIdle = new RandomIdleClock();

/** The yellow gem, the one that stands in every Square [S] `NaWorldStoneInterior::Create` 0x1866c54. */
export const SQUARE_GEM = idToCode(122800010);

export interface DrawnLayer {
  img: HTMLImageElement;
  flip: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

let probe: CanvasRenderingContext2D | null = null;

/** Whether a picture has something to touch within a few pixels of a point. */
export function opaqueNear(d: DrawnLayer, x: number, y: number): boolean {
  const reach = 5;
  const size = 2 * reach + 1;
  probe ??= Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true })!;
  probe.setTransform(1, 0, 0, 1, 0, 0);
  probe.clearRect(0, 0, size, size);
  if (d.flip) probe.setTransform(-1, 0, 0, 1, 2 * (d.x - x + reach) + d.w, 0);
  probe.drawImage(d.img, d.x - x + reach, d.y - y + reach, d.w, d.h);
  return probe.getImageData(0, 0, size, size).data.some((v, i) => i % 4 === 3 && v > 60);
}

/**
 * Shared isometric scene for Garden, Square and My Room: camera and gestures, native walking, the map's own tile
 * layer, placed objects with the original anchors, avatars, name labels and speech bubbles.
 */
export abstract class IsoView {
  protected readonly canvas: HTMLCanvasElement;
  protected readonly ctx: CanvasRenderingContext2D;
  protected readonly cache = new AssetCache();
  protected readonly avatars = new AvatarEngine();
  protected readonly sprites = new InteriorSprites(this.cache, () => this.cdnHost);
  protected readonly actors = new Map<string, IsoActor>();
  protected readonly pets = new PetPack(
    new PetSprites(this.cache, () => this.cdnHost),
    {
      rate: this.petScene().rate ?? 1,
      actor: (aid) => this.actors.get(aid),
      isMe: (aid) => aid === this.localAid,
      way: (from, to) => this.petWay(from, to),
      freeSpot: () => this.freeSpot(),
      ...this.petScene(),
    },
    (url) => this.cache.fetchBuffer(resolveAssetUrl(url, this.cdnHost)),
  );


  protected cdnHost = '';
  protected mapSize = 60;
  protected localAid = '';
  protected width = 1;
  protected height = 1;
  protected camX = 0;
  protected camY = 0;
  protected showActors = true;
  /** Camera zoom in the original's units: 1 shows 640 world px across a phone. */
  protected zoom = 1;
  protected minZoom = 0.4;
  protected maxZoom = 1.8;
  /** CSS px per world px. */
  protected scale = 1;

  protected ground: WorldGround | null = null;
  protected mapObjects: MapPackObject[] = [];
  private mapRootObjects: MapPackObject[] = [];
  private mapChildren = new Map<number, MapPackObject[]>();
  protected blocked: ReadonlySet<number> = new Set();
  private atlas: HTMLImageElement | null = null;
  protected loadedMap = '';
  private mapLoading = false;
  private calm = 0;

  private dpr = 1;
  private rafId = 0;
  private lastTime = 0;
  /** The camera was placed by hand and no longer follows the local avatar. */
  protected panned = false;
  private readonly marks = new EffectSet(this.cache, () => this.cdnHost, 'move_arrow.aniproj', 'move_arrow/');
  private readonly badges = new Map<string, HTMLImageElement | null>();
  private readonly gem = new EffectSet(this.cache, () => this.cdnHost, 'world_potal.aniproj', 'world_potal/');
  /** The last ground tap, the thing the avatar walks to, and the gem's sparkle. */
  private tapped: Mark | null = null;
  private goal: Mark | null = null;
  private sparkle: Mark | null = null;
  private readonly ring = new EffectSet(this.cache, () => this.cdnHost, 'cloudts.aniproj', 'cloudts/');
  /** The original's loading ring turns until then. */
  private busyUntil = 0;
  private hitBoxes: HitBox[] = [];
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; camX: number; camY: number; moved: boolean } | null = null;
  private pinch: { dist: number; zoom: number } | null = null;
  private held: Hold | null = null;
  /** Takes every touch of the scene while it is set. */
  protected grab: ((type: 'down' | 'move' | 'up', x: number, y: number) => void) | null = null;
  /** The camera goes to a place, or back to the player's avatar. */
  private shot: { to: WorldPoint | null; zoom: number; start: number; ms: number; from: { x: number; y: number; zoom: number } } | null = null;
  private readonly abort = new AbortController();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2D unavailable');
    this.ctx = ctx;
    window.addEventListener('resize', this.resize, { signal: this.abort.signal });
    this.bindPointers();
    this.resize();
    this.rafId = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.abort.abort();
  }

  /** Whether the scene stands complete: the map and every object in it are loaded. */
  get settled(): boolean {
    return this.calm > 5;
  }

  setCdnHost(host: string): void {
    this.cdnHost = host;
    this.avatars.setCdnHost(host);
    this.marks.ready(['arrow_01', 'arrow_02_roop']); // loads them before the first tap
    this.gem.ready(['01_patal_vitality']);
    this.ring.ready(['loading']);
  }

  /** Extra objects of the scene besides the map's own, in any order. */
  protected objects(): Iterable<PlacedObject> {
    return [];
  }

  /** Ground colour of a tile where the map has no art, or null for none. */
  protected abstract fallbackTile(tx: number, ty: number): string | null;
  protected abstract drawBackdrop(ctx: CanvasRenderingContext2D): void;
  /** Called at the start of each straight segment the local avatar walks. */
  protected onSegment(_from: IsoActor, _to: WorldPoint, _dir: Dir4): void {}
  protected onActorTap(_actor: IsoActor): void {}
  /** Handles a tap that hit no avatar; returns true when it consumed it. */
  protected onGroundTap(_world: WorldPoint): boolean {
    return false;
  }
  protected onObjectDrawn(_o: PlacedObject, _x: number, _y: number, _w: number, _h: number, _solid: HitBox['solid']): void {}
  /** Draws what stands on an object, right over it. */
  protected drawOnTop(_ctx: CanvasRenderingContext2D, _o: PlacedObject, _s: InteriorSprite): void {}
  /** What hangs over a thing that lies on the ground: people walk over the thing, but before and behind this. */
  protected drawAbove(_ctx: CanvasRenderingContext2D, _o: PlacedObject, _now: number): void {}
  /** Since when the object plays its second animation, if it does; `once` stays on the last frame, null goes by the item's file. */
  protected inUse(_o: PlacedObject): { start: number; once: boolean | null } | null {
    return null;
  }
  /** What a tap on this object does: a chair is sat on, scenery does nothing. */
  protected objectTap(o: PlacedObject): (() => void) | undefined {
    return this.sprites.get(o.code, o.dir)?.info.seat ? () => this.sitOn(o) : undefined;
  }
  /** The player has sat down on something. */
  protected onSat(_o: PlacedObject): void {}
  /** Drawn with an avatar, over it. */
  protected drawOver(_ctx: CanvasRenderingContext2D, _actor: IsoActor, _now: number): void {}
  /** Things of the scene that move about like avatars, drawn in their depth order. */
  protected movers(_now: number): Array<WorldPoint & { draw: () => void }> {
    return [];
  }
  /** Drawn on the bare ground, under every object. */
  protected drawUnderlay(_ctx: CanvasRenderingContext2D): void {}
  /** Drawn on the floor art (which may be water), under everything that stands. */
  protected drawOnFloor(_ctx: CanvasRenderingContext2D, _now: number): void {}
  protected drawOverlay(_ctx: CanvasRenderingContext2D, _now: number): void {}
  /**
   * Avatars have their names under them in Squares, Circle rooms and Room Parties, and nowhere else [S] callers of
   * `NaWorldBaseUILayer::AddAvatarName` 0x20ebe90, `NaRoomPartyLayer` 0x1f0a228 and `NaCircleRoomManager` 0x24c12e4.
   */
  protected get named(): boolean {
    return false;
  }

  // ---- map ----

  protected mapMusic: Uint8Array | null = null;

  protected async loadMap(folder: 'garden' | 'world' | 'circle', stem: string): Promise<void> {
    if (this.loadedMap === stem) return;
    this.loadedMap = stem;
    this.mapLoading = true;
    this.ground = null;
    this.atlas = null;
    this.edge = null;
    this.mapMusic = null;
    this.mapObjects = [];
    this.mapRootObjects = [];
    this.mapChildren.clear();
    this.blocked = new Set();
    try {
      const url = resolveAssetUrl(`/${folder}/${encodeURIComponent(stem)}.mworldpack`, this.cdnHost);
      const pack = await parseWorldPack(await this.cache.fetchBuffer(url));
      if (this.loadedMap !== stem) return;
      if (pack.ground) {
        this.ground = pack.ground;
        this.mapSize = pack.ground.width;
        this.blocked = pack.ground.blocked;
        this.minZoom = Math.max(0.2, pack.ground.minZoom || 0.2);
        this.maxZoom = Math.min(3, pack.ground.maxZoom || 1.8);
        const { width, height, marginX, marginY } = pack.ground;
        this.edge = { x0: marginX, x1: width * 2 * TILE_HALF_W - marginX, y0: marginY, y1: height * 2 * TILE_HALF_H - marginY };
        this.setZoom(this.zoom);
      }
      this.mapObjects = pack.objects;
      const byIdx = new Set(pack.objects.map((o) => o.idx));
      this.mapRootObjects = [];
      this.mapChildren.clear();
      for (const o of pack.objects) {
        if (o.parentIdx && byIdx.has(o.parentIdx)) {
          let list = this.mapChildren.get(o.parentIdx);
          if (!list) {
            list = [];
            this.mapChildren.set(o.parentIdx, list);
          }
          list.push(o);
        } else {
          this.mapRootObjects.push(o);
        }
      }
      for (const list of this.mapChildren.values()) {
        list.sort((a, b) => a.tx + a.ty - (b.tx + b.ty));
      }
      this.mapMusic = pack.music;
      const png = pack.tiles.get(pack.tileNames[0]);
      const atlas = png ? await decodePng(png) : null;
      if (this.loadedMap === stem) this.atlas = atlas;
    } catch {
      // The operator serves no such map: the fallback ground stays.
    }
    if (this.loadedMap === stem) this.mapLoading = false;
  }

  protected tilePx(tx: number, ty: number): WorldPoint {
    return squareTileToPx(tx, ty, this.mapSize);
  }

  protected pxTile(px: number, py: number): TileCoord {
    return squarePxToTile(px, py, this.mapSize);
  }

  // ---- actors ----

  protected putActor(
    aid: string,
    name: string,
    appearance: AvatarAppearance,
    at: WorldPoint,
    teleport = false,
  ): IsoActor {
    const old = this.actors.get(aid);
    if (old) {
      const outfitChanged = !sameItemCodes(old.appearance.items, appearance.items) || old.appearance.animal !== appearance.animal;
      old.name = name;
      old.appearance = appearance;
      if (teleport || outfitChanged) old.anim?.reset();
      if (teleport) {
        old.px = at.px;
        old.py = at.py;
        old.route = [];
        old.seat = undefined;
        old.pose = null;
        old.action = null;
        old.onArrive = undefined;
        old.speed = undefined;
      }
      return old;
    }
    const actor: IsoActor = {
      aid,
      name,
      isLocal: aid === this.localAid,
      px: at.px,
      py: at.py,
      dir: 0,
      appearance,
      route: [],
      bubble: null,
      action: null,
      phase: Math.random() * 1e4,
      came: aid === this.localAid ? undefined : performance.now(),
      anim: new ClipClock(),
    };
    this.actors.set(aid, actor);
    return actor;
  }

  /** Clears every actor, pet, brain and ground mark when leaving or changing worlds (`_ClearWorldCommon` 0x1879b70). */
  protected resetActors(): void {
    this.actors.clear();
    this.pets.only(() => false);
    this.brains.clear();
    this.tapped = null;
    this.goal = null;
    this.sparkle = null;
    this.shot = null;
    this.panned = false;
    this.busyUntil = 0;
  }

  getActor(aid: string): IsoActor | undefined {
    return this.actors.get(aid);
  }

  /** Another player walks straight to the target the server relayed (`MoveActor` with a one-point path). */
  protected moveActor(aid: string, target: WorldPoint): void {
    const actor = this.actors.get(aid);
    if (!actor || actor.isLocal) return;
    actor.action = null;
    actor.route = [target];
  }

  // ---- those who are there without a player ----

  private readonly brains = new Map<string, NpcBrain<PlacedObject>>();

  /** Lets an avatar act by itself. */
  protected enliven(aid: string, kind: NpcKind): void {
    if (!this.brains.has(aid)) this.brains.set(aid, new NpcBrain(kind, this.body(aid)));
  }

  /** From now on a player moves it. */
  protected handOver(aid: string): void {
    this.brains.delete(aid);
  }

  protected isNpc(aid: string): boolean {
    return this.brains.has(aid);
  }

  /** Tells them what the player does. */
  notice(what: Notice, at?: WorldPoint): void {
    const tile = at && this.pxTile(at.px, at.py);
    for (const brain of this.brains.values()) brain.notice(what, tile);
  }

  /** The player sets off to `end`. */
  protected onHeroWalk(_end: WorldPoint): void {
    this.notice('elsewhere');
  }

  /** The things of a category somebody can use; only those already loaded. */
  protected usable(category: number): PlacedObject[] {
    return [...this.mapObjects, ...this.objects()].filter((o) => this.sprites.get(o.code, o.dir)?.info.category === category);
  }

  /** The free tile closest to one [S] `MpPathManager::SearchAvatarWalkableTile` 0x2babd60. */
  protected freeTile(near: TileCoord, but?: IsoActor): TileCoord {
    const blocked = this.blockedNow();
    for (const a of this.actors.values()) {
      const t = this.pxTile(a.px, a.py);
      if (a !== but) blocked.add(tileKey(Math.round(t.tx), Math.round(t.ty)));
    }
    let best = near;
    let far = Infinity;
    for (let tx = 0; tx < this.mapSize; tx++) {
      for (let ty = 0; ty < this.mapSize; ty++) {
        const d = Math.hypot(tx - near.tx, ty - near.ty);
        if (d < far && !blocked.has(tileKey(tx, ty))) [best, far] = [{ tx, ty }, d];
      }
    }
    return best;
  }

  /** The free tile beside an object that is closest to `from` [S] `FindInteractionTriggerTile` 0x29f9f3c, `GetActorMovePathInfo` 0x194dd38. */
  protected beside(o: PlacedObject, from: WorldPoint, but?: WorldPoint | null): WorldPoint | null {
    const info = this.sprites.get(o.code, o.dir)?.info;
    if (!info) return null;
    const { w, h } = interiorFootprint(info, o.dir);
    const blocked = this.blockedNow();
    const me = this.pxTile(from.px, from.py);
    const not = but && this.pxTile(but.px, but.py);
    let best: TileCoord | null = null;
    let far = Infinity;
    for (let y = o.ty; y < o.ty + h; y++) {
      for (let x = o.tx; x < o.tx + w; x++) {
        for (const [tx, ty] of [[x + 1, y], [x, y - 1], [x - 1, y], [x, y + 1]]) {
          if (tx < 0 || ty < 0 || tx >= this.mapSize || ty >= this.mapSize || blocked.has(tileKey(tx, ty))) continue;
          if (not && Math.round(not.tx) === tx && Math.round(not.ty) === ty) continue;
          const d = Math.hypot(tx - me.tx, ty - me.ty);
          if (d < far) [best, far] = [{ tx, ty }, d];
        }
      }
    }
    return best && this.tilePx(best.tx, best.ty);
  }

  /** Where a button over an object stands. */
  protected iconSpot(o: PlacedObject, s: InteriorSprite): WorldPoint {
    const c = this.centre(o);
    return interiorIcon(s.info, o.dir, s.layers.map((l) => l.img.naturalHeight), c.px, c.py);
  }

  protected getUp(actor: IsoActor): void {
    if (actor.seat) Object.assign(actor, actor.seat.up);
    Object.assign(actor, { seat: undefined, pose: null, action: null, route: [], onArrive: undefined });
  }

  private body(aid: string): NpcBody<PlacedObject> {
    const me = () => this.actors.get(aid);
    const go = (to: WorldPoint, onArrive?: () => void): boolean => {
      const actor = me();
      if (!actor) return false;
      this.getUp(actor);
      actor.route = this.wayTo(actor, to);
      if (actor.route.length > 0) {
        actor.onArrive = onArrive;
        this.startSegment(actor);
      } else onArrive?.();
      return true;
    };
    const look = (actor: IsoActor, px: number) => {
      actor.dir = px >= actor.px ? 0 : 3;
    };
    return {
      walk: (to) => go(this.tilePx(to.tx, to.ty)),
      walking: () => (me()?.route.length ?? 0) > 0,
      playing: () => me()?.action != null || (me()?.pose != null && !me()?.seat),
      somewhere: () => this.freeTile({ tx: Math.floor(Math.random() * this.mapSize), ty: Math.floor(Math.random() * this.mapSize) }),
      play: (clip, loop, at) => {
        const actor = me();
        if (!actor) return;
        this.getUp(actor);
        const target = at && this.tilePx(at.tx, at.ty);
        if (target) actor.dir = dir4(target.px - actor.px, target.py - actor.py);
        if (!TURNED.test(clip)) actor.dir = actor.dir <= 1 ? 0 : 3;
        if (loop) actor.pose = { clip, start: performance.now() };
        else if (clip === 'away_sleep') actor.pose = { clip, start: performance.now(), then: 'away_sleep_idle' }; // until the next idea
        else if (clip !== 'idle') actor.action = { clip, start: performance.now(), then: FOLLOW_UP[clip] };
      },
      find: (category) => {
        const free = this.usable(category).filter((o) => ![...this.actors.values()].some((a) => a.aid !== aid && sameThing(a.seat?.on, o)));
        return free[Math.floor(Math.random() * free.length)] ?? null;
      },
      use: (o, clip) => {
        const info = this.sprites.get(o.code, o.dir)?.info;
        if (!info) return false;
        const f = interiorFootprint(info, o.dir);
        const c = this.tilePx(o.tx + (f.w - 1) / 2, o.ty + (f.h - 1) / 2);
        const seat = !clip && this.seatOf(o);
        return go(seat || c, () => {
          const actor = me();
          if (!actor) return;
          if (seat) this.sit(actor, o, seat);
          else if (clip) {
            look(actor, c.px);
            actor.action = { clip, start: performance.now() };
          }
        });
      },
    };
  }

  say(aid: string, text: string, whisper = false): void {
    const actor = this.actors.get(aid);
    if (actor) actor.bubble = { text, until: performance.now() + 6500, whisper };
  }

  /** Plays the original animation of an actor state id (1:1 `ct_actor.awd` `link` for `away_sleep` / `away_situp`). */
  playAction(aid: string, state: number, start = performance.now()): void {
    const actor = this.actors.get(aid);
    const clip = ACTION_CLIPS[state];
    if (!actor || !clip) return;
    if (actor.pose?.cancelOnMove) actor.pose = null;
    if (state === 10) {
      actor.action = null;
      actor.pose = { clip: 'away_sleep', start, then: 'away_sleep_idle', audible: true, cancelOnMove: true };
    } else if (state === 11) {
      actor.action = null;
      actor.pose = { clip: 'away_sleep_idle', start, audible: true, cancelOnMove: true };
    } else {
      actor.action = { clip, start, then: FOLLOW_UP[clip] };
    }
  }

  /** Whether the local hero may trigger 40 s random-idle animations in this scene state. */
  protected allowRandomIdle(): boolean {
    return true;
  }

  /** The state that idle really shows. */
  protected idleState(state: number): number {
    return state;
  }

  /** Called when the local hero starts a random-idle animation (`AvActorManager::BeginStateAction` 0x29d22cc). */
  protected onHeroRandomIdle(_state: number, _dir: Dir4): void {}

  /** Plays a clip once by its name. */
  protected playClip(actor: IsoActor, clip: string): void {
    actor.action = { clip, start: performance.now() };
  }

  /** The clip's own sounds; only the player's own avatar is heard. */
  private hear(actor: IsoActor, clip: string, start: number, now: number): void {
    if (!actor.isLocal) return;
    const from = actor.heard?.start === start ? actor.heard.to : -0.001;
    const to = (now - start) / 1000;
    for (const id of this.avatars.clipSounds(actor.appearance.animal, clip, from, to)) soundEngine.playClipSound(id);
    actor.heard = { start, to };
  }

  /** How pets go about here, and who hears of it. Asked while the scene is being made. */
  protected petScene(): Partial<PetScene> {
    return {};
  }

  /** Gives an avatar its pet (or none). */
  protected setPet(aid: string, pet: Omit<PetLook, 'owner'> | null): void {
    this.pets.only((p) => p.owner !== aid || p.id === pet?.id);
    if (pet && this.actors.has(aid)) this.pets.put({ ...pet, owner: aid });
  }

  /** Somewhere a pet can stand. */
  private freeSpot(): WorldPoint {
    const blocked = this.blockedNow();
    for (let i = 0; i < 40; i++) {
      const tx = Math.floor(Math.random() * this.mapSize);
      const ty = Math.floor(Math.random() * this.mapSize);
      if (!blocked.has(tileKey(tx, ty))) return this.tilePx(tx, ty);
    }
    return this.tilePx(this.mapSize / 2, this.mapSize / 2);
  }

  private petWay(from: WorldPoint, to: WorldPoint): WorldPoint[] {
    const blocked = this.blockedNow();
    const last = this.mapSize - 1;
    const [start, goal] = [this.pxTile(from.px, from.py), this.pxTile(to.px, to.py)];
    const [gx, gy] = [Math.round(goal.tx), Math.round(goal.ty)];
    const free = gx >= 0 && gy >= 0 && gx <= last && gy <= last && !blocked.has(tileKey(gx, gy));
    const path = findTilePath(start, goal, blocked, { minX: 0, maxX: last, minY: 0, maxY: last }, 1500);
    if (path.length === 0) return free ? [to] : [];
    const way = simplifyPath(start, path, blocked).map((t) => this.tilePx(t.tx, t.ty));
    const end = path[path.length - 1];
    if (free && end.tx === gx && end.ty === gy) way[way.length - 1] = to; // not only to the middle of the tile
    return way;
  }

  private tapPet(tapped: PetLook): void {
    const pet = this.pets.touch(tapped);
    const me = this.actors.get(this.localAid);
    if (pet && me && (!me.pose || me.pose.cancelOnMove)) {
      if (me.pose?.cancelOnMove) me.pose = null;
      this.onRide(pet, !pet.riding);
    } else if (tapped.owner !== this.localAid) this.onPetTap(tapped);
  }

  /** A tap on somebody else's pet [S] `NaPetStrokeMgr::OnEndPetTouchHandler` 0x20b156c. */
  protected onPetTap(_pet: PetLook): void {}

  /** The player taps their own riding pet, to get on or off. */
  protected onRide(_pet: PetLook, _on: boolean): void {}

  /** The player on a pet wants to do something that takes feet. */
  protected onRideBlocked(_pet: PetLook): void {}

  protected blockedByRide(): boolean {
    const pet = this.pets.mount(this.localAid);
    if (pet) this.onRideBlocked(pet);
    return Boolean(pet);
  }

  get riding(): boolean {
    return Boolean(this.pets.mount(this.localAid));
  }

  private drawPet(ctx: CanvasRenderingContext2D, pet: PetLook & WorldPoint, rider?: (y: number) => void): void {
    const p = this.toScreen(pet.px, pet.py);
    const r = 300 * this.scale;
    if (p.x < -r || p.x > this.width + r || p.y < 0 || p.y > this.height + r) return;
    const s = this.scale;
    const base = ctx.getTransform();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(s, s);
    this.pets.draw(
      ctx,
      pet,
      rider &&
        ((x, y) => {
          ctx.save();
          ctx.setTransform(base);
          ctx.translate(x * s, 0);
          rider(y * s);
          ctx.restore();
        }),
    );
    ctx.restore();
    const box = this.pets.box(pet);
    const [w, h] = [box.wide * s, box.tall * s];
    if (!rider || pet.owner === this.localAid) this.addHitBox(p.x - w / 2, p.y - h, w, h, () => this.tapPet(pet));
  }

  /** Whether avatars must walk around a placed object. */
  protected isSolid(_o: PlacedObject): boolean {
    return true;
  }

  /** The map's own collision plus the footprints of the objects placed on it. */
  protected blockedNow(): Set<number> {
    const out = new Set(this.blocked);
    for (const o of this.objects()) {
      const info = this.isSolid(o) ? this.sprites.get(o.code, o.dir)?.info : undefined;
      if (!info || FLOOR_CATEGORIES.has(info.category)) continue;
      const f = interiorFootprint(info, o.dir);
      for (let x = 0; x < f.w; x++) for (let y = 0; y < f.h; y++) out.add(tileKey(o.tx + x, o.ty + y));
    }
    return out;
  }

  /** Walks to a point; `over` is the thing the avatar goes to, if any, and gets the mark. */
  walkTo(target: WorldPoint, onArrive?: () => void, over?: WorldPoint): void {
    const local = this.actors.get(this.localAid);
    if (!local || this.mapLoading) return;
    if (local.seat) {
      Object.assign(local, local.seat.up, { pose: null, seat: undefined });
    }
    if (local.pose?.cancelOnMove) local.pose = null;
    if (local.pose) return;
    const route = this.wayTo(local, target);
    this.panned = false;
    local.action = null;
    if (route.length === 0) {
      onArrive?.();
      return;
    }
    local.route = route;
    local.onArrive = onArrive;
    this.onHeroWalk(route[route.length - 1]);
    const { px, py } = over ?? route[route.length - 1];
    const mark = { px, py: py + 30, start: performance.now() };
    this.goal = over ? mark : null;
    this.tapped = over ? null : mark;
    soundEngine.playSfx(over ? 'move_npc' : 'move_point');
    this.startSegment(local);
  }

  private wayTo(from: WorldPoint, target: WorldPoint): WorldPoint[] {
    const blocked = this.blockedNow();
    const start = this.pxTile(from.px, from.py);
    const last = this.mapSize - 1;
    const path = findTilePath(start, this.pxTile(target.px, target.py), blocked, { minX: 0, maxX: last, minY: 0, maxY: last }, 6000);
    return path.length ? simplifyPath(start, path, blocked).map((t) => this.tilePx(t.tx, t.ty)) : [];
  }

  private startSegment(actor: IsoActor): void {
    const next = actor.route[0];
    actor.dir = dir4(next.px - actor.px, next.py - actor.py);
    if (actor.isLocal) this.onSegment(actor, next, actor.dir);
  }

  private stepActor(actor: IsoActor, dt: number, now: number): void {
    const wasWalking = actor.route.length > 0;
    let left = (actor.speed ?? WALK_SPEED) * dt;
    while (actor.route.length > 0 && left > 0) {
      const next = actor.route[0];
      const dx = next.px - actor.px;
      const dy = next.py - actor.py;
      const dist = Math.hypot(dx, dy);
      if (dist > left) {
        actor.dir = dir4(dx, dy);
        actor.px += (dx / dist) * left;
        actor.py += (dy / dist) * left;
        break;
      }
      left -= dist;
      actor.px = next.px;
      actor.py = next.py;
      actor.route.shift();
      if (actor.route.length > 0) {
        this.startSegment(actor);
      } else {
        if (actor.isLocal) this.goal = null;
        const done = actor.onArrive;
        actor.onArrive = undefined;
        done?.();
      }
    }
    if (actor.bubble && now > actor.bubble.until) actor.bubble = null;
    if (actor.route.length > 0 && actor.pose?.cancelOnMove) actor.pose = null;

    const mount = this.pets.mount(actor.aid)?.code ?? '';
    if (actor.isLocal && !this.mapLoading) {
      const heroIdle = !mount && actor.route.length === 0 && !actor.action && !actor.pose && this.allowRandomIdle();
      const beat = heroRandomIdle.step(now, heroIdle);
      if (beat !== null) {
        const idleState = this.idleState(beat);
        this.playAction(actor.aid, idleState, now);
        this.onHeroRandomIdle(idleState, actor.dir);
      }
    }

    const a = actor.appearance;
    a.facingRight = actor.dir <= 1;
    a.back = actor.dir === 1 || actor.dir === 2;

    let mode: SyncActorAnimInput['mode'] = 'idle';
    let clip = 'idle';
    let explicitStart: number | undefined;
    if (actor.route.length > 0) {
      mode = 'walk';
      clip = 'walk';
    } else if (actor.action) {
      const { action } = actor;
      const seconds = this.avatars.clipDuration(a.animal, action.clip, a.back);
      if (action.then) this.avatars.clipDuration(a.animal, action.then, a.back);
      if (seconds === null) {
        action.asked ??= now;
        action.start = now;
        if (now - action.asked > 3000) actor.action = null; // not served
      } else if (now - action.start >= seconds * 1000) {
        actor.action = action.then ? { clip: action.then, start: action.start + seconds * 1000 } : null;
      }
      if (seconds !== null && actor.action) this.hear(actor, actor.action.clip, actor.action.start, now);
      if (actor.action) {
        mode = 'action';
        clip = actor.action.clip;
        explicitStart = actor.action.start;
      }
    } else if (actor.pose) {
      const { pose } = actor;
      if (pose.then) {
        const seconds = this.avatars.clipDuration(a.animal, pose.clip, a.back);
        this.avatars.clipDuration(a.animal, pose.then, a.back);
        if (seconds === null) {
          pose.asked ??= now;
          pose.start = now;
          if (now - pose.asked > 3000) actor.pose = null;
        } else if (now - pose.start >= seconds * 1000) {
          actor.pose = { clip: pose.then, start: pose.start + seconds * 1000, audible: pose.audible, cancelOnMove: pose.cancelOnMove };
        }
      }
      if (actor.pose) {
        if (actor.pose.audible) this.hear(actor, actor.pose.clip, actor.pose.start, now);
        mode = 'pose';
        clip = actor.pose.clip;
        explicitStart = actor.pose.start;
      }
    }

    if (mount) {
      const glad = actor.action?.clip === 'heart_get';
      mode = glad ? 'ride_action' : 'ride';
      clip = `${itemAssetBasePath(mount)}/{rig}_ride_${glad ? 'happy' : 'idle'}_action.avb`;
      explicitStart = glad ? actor.action!.start : undefined;
    }

    a.animation = clip;
    actor.anim ??= new ClipClock();
    a.animationStart = syncActorAnim(actor.anim, {
      mode,
      dir: actor.dir,
      clipKey: this.avatars.activeClipKey(a),
      now,
      explicitStart,
      wasWalking,
      isLocal: actor.isLocal,
      phase: actor.phase,
    });
  }

  // ---- camera and input ----

  recenter(): void {
    const local = this.actors.get(this.localAid);
    if (local) this.focus(local);
  }

  protected focus(at: WorldPoint): void {
    this.camX = at.px;
    this.camY = at.py + AVATAR_HEIGHT / 2;
    this.panned = false;
  }

  /** Moves the camera to `to` and stays there; null brings it back to the avatar. */
  protected lookAt(to: WorldPoint | null, zoom: number, ms: number): void {
    this.shot = { to, zoom, ms, start: performance.now(), from: { x: this.camX, y: this.camY, zoom: this.zoom } };
  }

  private stepShot(now: number, local?: IsoActor): void {
    const { shot } = this;
    if (!shot) return;
    const t = Math.min(1, (now - shot.start) / shot.ms);
    const e = 1 - (1 - t) ** 3;
    const to = shot.to ?? (local ? { px: local.px, py: local.py + AVATAR_HEIGHT / 2 } : { px: this.camX, py: this.camY });
    this.camX = shot.from.x + (to.px - shot.from.x) * e;
    this.camY = shot.from.y + (to.py - shot.from.y) * e;
    this.setZoom(shot.from.zoom + (shot.zoom - shot.from.zoom) * e);
    if (t === 1 && !shot.to) {
      this.shot = null;
      this.panned = false;
    }
  }

  /** The part of the map the camera may show; null while it is not known. */
  private edge: { x0: number; y0: number; x1: number; y1: number } | null = null;

  protected setZoom(zoom: number): void {
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom));
    this.scale = this.zoom * nativeScale(this.width, this.height);
  }

  /** Keeps the view inside the map, or the map in the middle where the view is the larger one [S] `SbCamera::ConstraintLayerPos` 0x2ab9118. */
  private keepInside(): void {
    const { edge } = this;
    if (!edge || this.shot) return;
    const keep = (at: number, view: number, from: number, to: number) => (view >= to - from ? (from + to) / 2 : Math.max(from + view / 2, Math.min(to - view / 2, at)));
    this.camX = keep(this.camX, this.width / this.scale, edge.x0, edge.x1);
    this.camY = keep(this.camY, this.height / this.scale, edge.y0, edge.y1);
  }

  /** What shows beyond the map. */
  protected beyond(fallback: string): string {
    return this.ground?.beyond ?? fallback;
  }

  protected toScreen(px: number, py: number): { x: number; y: number } {
    return {
      x: (px - this.camX) * this.scale + this.width / 2,
      y: (this.camY - py) * this.scale + this.height / 2,
    };
  }

  protected toWorld(x: number, y: number): WorldPoint {
    return {
      px: (x - this.width / 2) / this.scale + this.camX,
      py: this.camY - (y - this.height / 2) / this.scale,
    };
  }

  private readonly resize = (): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width || window.innerWidth);
    this.height = Math.max(1, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.setZoom(this.zoom);
  };

  private bindPointers(): void {
    const signal = this.abort.signal;
    const at = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const spread = () => {
      const [a, b] = [...this.pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener(
      'pointerdown',
      (e) => {
        this.canvas.setPointerCapture(e.pointerId);
        const p = at(e);
        this.pointers.set(e.pointerId, p);
        if (this.grab) this.grab('down', p.x, p.y);
        else if (this.shot) return;
        else if (this.pointers.size === 1 && (this.held = this.boxAt(p.x, p.y)?.hold?.(p.x, p.y) ?? null)) return;
        else if (this.pointers.size === 1) {
          this.drag = { ...p, camX: this.camX, camY: this.camY, moved: false };
        } else {
          this.drag = null;
          this.held?.end();
          this.held = null;
          if (this.pointers.size === 2) this.pinch = { dist: spread(), zoom: this.zoom };
        }
      },
      { signal },
    );
    this.canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!this.pointers.has(e.pointerId)) {
          const p = at(e);
          if (e.pointerType === 'mouse') this.canvas.toggleAttribute('data-hot', this.hitAt(p.x, p.y) !== undefined);
          return;
        }
        const p = at(e);
        this.pointers.set(e.pointerId, p);
        if (this.grab) this.grab('move', p.x, p.y);
        else if (this.held) this.held.move(p.x, p.y);
        else if (this.pinch && this.pointers.size === 2) {
          if (this.pinch.dist > 10) this.setZoom((this.pinch.zoom * spread()) / this.pinch.dist);
        } else if (this.drag) {
          const dx = p.x - this.drag.x;
          const dy = p.y - this.drag.y;
          if (this.drag.moved || Math.hypot(dx, dy) > 8) {
            this.drag.moved = true;
            this.panned = true;
            this.camX = this.drag.camX - dx / this.scale;
            this.camY = this.drag.camY + dy / this.scale;
          }
        }
      },
      { signal },
    );
    const release = (e: PointerEvent, tap: boolean) => {
      if (!this.pointers.delete(e.pointerId)) return;
      const p = at(e);
      this.grab?.('up', p.x, p.y);
      this.held?.end();
      this.held = null;
      const clicked = tap && this.drag && !this.drag.moved;
      this.pinch = null;
      this.drag = null;
      if (clicked && !this.grab) this.tap(p.x, p.y);
    };
    this.canvas.addEventListener('pointerup', (e) => release(e, true), { signal });
    this.canvas.addEventListener('pointercancel', (e) => release(e, false), { signal });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!this.shot) this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      },
      { passive: false, signal },
    );
  }

  private tap(x: number, y: number): void {
    const hit = this.hitAt(x, y);
    if (hit) return hit();
    const world = this.toWorld(x, y);
    if (!this.onGroundTap(world)) this.walkTo(world);
  }

  /** The button over an avatar's head [S] `NaAniButton`: 80 x 80, standing 200 above the feet; `size` is screen px to one of its own. */
  protected drawAniButton(
    ctx: CanvasRenderingContext2D,
    set: EffectSet,
    symbol: string,
    now: number,
    over: WorldPoint,
    size: number,
    hit?: () => void,
    opts?: AniButtonDrawOptions,
  ): void {
    const p = this.toScreen(over.px, over.py + 200);
    const y = p.y - 40 * size;
    const squeeze = opts?.touchedAt !== undefined ? aniButtonSqueeze(now - opts.touchedAt) : 1;
    ctx.save();
    ctx.translate(p.x, y);
    ctx.scale(size, size);
    ctx.save();
    ctx.scale(squeeze, squeeze);
    set.draw(ctx, symbol, now);
    ctx.restore();
    if (opts?.loading) {
      opts.loading.set.draw(ctx, '19_prograss', Math.max(0, now - opts.loading.startedAt));
    }
    ctx.restore();
    const reach = Math.max(22, 40 * size);
    this.addHitBox(p.x - reach, y - reach, 2 * reach, 2 * reach, opts?.loading ? () => undefined : hit ?? (() => undefined));
  }

  protected addHitBox(x: number, y: number, w: number, h: number, hit: () => void, solid?: HitBox['solid'], hold?: HitBox['hold']): void {
    this.hitBoxes.push({ x, y, w, h, hit, solid, hold });
  }

  private boxAt(x: number, y: number): HitBox | undefined {
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const b = this.hitBoxes[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && (b.solid?.(x, y) ?? true)) return b;
    }
    return undefined;
  }

  /** The action of the topmost thing at a point. */
  private hitAt(x: number, y: number): (() => void) | undefined {
    return this.boxAt(x, y)?.hit;
  }

  /** The middle of an object's back tile, as high as it stands. */
  private centre(o: PlacedObject): WorldPoint {
    const c = this.tilePx(o.tx, o.ty);
    return { px: c.px, py: c.py + (o.lift ?? 0) };
  }

  /** Walks to a chair and sits down on it; the next walk stands up again. */
  protected sitOn(o: PlacedObject): void {
    const seat = this.seatOf(o);
    if (!seat) return;
    this.walkTo(seat, () => {
      const me = this.actors.get(this.localAid);
      if (!me || this.blockedByRide()) return;
      this.sit(me, o, seat);
      this.onSat(o);
    }, seat);
  }

  private seatOf(o: PlacedObject): WorldPoint | null {
    const info = this.sprites.get(o.code, o.dir)?.info;
    const c = this.centre(o);
    return info ? interiorSeat(info, o.dir, c.px, c.py) : null;
  }

  private sit(actor: IsoActor, o: PlacedObject, at: WorldPoint): void {
    const clip = this.sprites.get(o.code, o.dir)?.info.seat?.clip ?? 'sit_chair';
    actor.seat = { up: { px: actor.px, py: actor.py }, on: o };
    const dir = TURNED.test(clip) ? o.dir : o.dir <= 1 ? 0 : 3;
    Object.assign(actor, { px: at.px, py: at.py, dir, action: null, pose: { clip, start: performance.now(), then: clip === 'fish_idle' ? undefined : `${clip}_idle` } });
  }

  // ---- drawing ----

  private readonly loop = (now: number): void => {
    const dt = this.lastTime ? Math.min(0.1, (now - this.lastTime) / 1000) : 0;
    this.lastTime = now;
    this.calm = this.mapLoading || this.sprites.pending > 0 ? 0 : this.calm + 1;
    for (const actor of this.actors.values()) this.stepActor(actor, dt, now);
    for (const [aid, brain] of this.brains) {
      if (this.actors.has(aid)) brain.step(dt, now);
      else this.brains.delete(aid);
    }
    this.pets.step(dt, now);
    const local = this.actors.get(this.localAid);
    this.stepShot(now, local);
    if (local && !this.panned && !this.shot) {
      const follow = Math.min(1, dt * 6);
      this.camX += (local.px - this.camX) * follow;
      this.camY += (local.py + AVATAR_HEIGHT / 2 - this.camY) * follow;
    }
    this.keepInside();

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.hitBoxes = [];
    this.drawBackdrop(ctx);
    this.drawGround(ctx);
    this.drawUnderlay(ctx);
    this.drawScene(ctx, now);
    this.drawMarks(ctx, now);
    this.drawOverlay(ctx, now);
    this.rafId = requestAnimationFrame(this.loop);
  };

  /** Atlas cell of a tile, or -1. */
  protected cell(tx: number, ty: number): number {
    return this.ground ? this.ground.cells[ty * this.mapSize + tx] : -1;
  }

  protected atlasImage(): HTMLImageElement | null {
    return this.atlas;
  }

  private drawGround(ctx: CanvasRenderingContext2D): void {
    const atlas = this.atlasImage();
    const cols = atlas ? Math.max(1, Math.round(atlas.naturalWidth / 84)) : 1;
    const s = this.scale;
    // ponytail: draws every visible tile per frame; cache sectors to canvases if far zoom-out gets slow on phones.
    const corners = [
      this.toWorld(0, 0),
      this.toWorld(this.width, 0),
      this.toWorld(0, this.height),
      this.toWorld(this.width, this.height),
    ].map((p) => this.pxTile(p.px, p.py));
    const n = this.mapSize - 1;
    const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.tx))) - 1);
    const maxX = Math.min(n, Math.ceil(Math.max(...corners.map((c) => c.tx))) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.ty))) - 1);
    const maxY = Math.min(n, Math.ceil(Math.max(...corners.map((c) => c.ty))) + 1);
    const hw = TILE_HALF_W * s;
    const hh = TILE_HALF_H * s;
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const w = this.tilePx(tx, ty);
        const c = this.toScreen(w.px, w.py);
        if (c.x + hw < 0 || c.x - hw > this.width || c.y + hh < 0 || c.y - hh > this.height) continue;
        const cell = this.cell(tx, ty);
        if (atlas && cell >= 0) {
          // `MpLayerSector::GetTextureRect` (0x2ba60d0) and `AddTile` (0x2ba6668).
          const sx = (cell % cols) * 84 + 1;
          const sy = Math.floor(cell / cols) * 42 + 1;
          ctx.drawImage(atlas, sx, sy, 82, 41, c.x - 41 * s, c.y - 19 * s, 82 * s, 41 * s);
          continue;
        }
        const fill = this.ground && atlas ? null : this.fallbackTile(tx, ty);
        if (!fill) continue;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - hh - 0.5);
        ctx.lineTo(c.x + hw + 0.5, c.y);
        ctx.lineTo(c.x, c.y + hh + 0.5);
        ctx.lineTo(c.x - hw - 0.5, c.y);
        ctx.fill();
      }
    }
  }

  /** `inside` draws who sits there: before the back layer, behind the front one (z 500000000 between -800000000 and 700000000) [S] `AddInSprite` 0x29f4974. */
  protected drawSprite(ctx: CanvasRenderingContext2D, sprite: InteriorSprite, o: PlacedObject, inside?: () => void): void {
    const c = this.centre(o);
    const corner = interiorCorner(sprite.info, c.px, c.py);
    const { anis, plays, playsAlone } = sprite.info;
    const use = this.inUse(o);
    const shown = !sprite.effects ? [] : !use ? anis : playsAlone ? plays : [...anis, ...plays];
    const time = (a: InteriorAni) => {
      if (!use || !plays.includes(a)) return performance.now();
      const ms = performance.now() - use.start;
      const passes = use.once === null ? a.times : Number(use.once);
      return passes ? Math.min(ms, Math.max(0, passes * sprite.effects!.duration(a.symbol) - 1)) : ms;
    };
    // The item's own looping animations [S] `ArtsIn::CInObject::UpdateAnimationDir` 0x29f036c.
    const animate = (depth: number) => {
      for (const a of shown) {
        if (a.dir !== o.dir || a.depth !== depth) continue;
        const p = this.toScreen(corner.left + a.x, corner.bottom + a.y);
        if (p.x < -200 || p.x > this.width + 200 || p.y < -200 || p.y > this.height + 200) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(this.scale, this.scale);
        sprite.effects!.draw(ctx, a.symbol, time(a));
        ctx.restore();
      }
    };
    animate(0);
    let middle = false;
    const between = () => {
      if (middle) return;
      middle = true;
      animate(1);
      inside?.();
      animate(3);
    };
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    // Until its animation is loaded, the still picture stands in.
    const plain = (list: InteriorAni[]) => !list.some((a) => a.dir === o.dir && sprite.effects?.duration(a.symbol));
    const replaced = (sprite.info.replaced && !plain(anis)) || (use !== null && sprite.info.hides && !plain(plays));
    const drawn: DrawnLayer[] = [];
    for (const layer of sprite.layers) {
      const at = interiorOrigin(sprite.info, o.dir, layer.layer, c.px, c.py);
      const w = layer.img.naturalWidth * this.scale;
      const h = layer.img.naturalHeight * this.scale;
      const p = this.toScreen(at.left, at.bottom);
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y - h);
      x1 = Math.max(x1, p.x + w);
      y1 = Math.max(y1, p.y);
      drawn.push({ img: layer.img, flip: layer.flip, x: p.x, y: p.y - h, w, h });
      if (replaced || p.x > this.width || p.x + w < 0 || p.y < 0 || p.y - h > this.height) continue;
      if (layer.layer === 1) between();
      this.blit(ctx, layer.img, layer.flip, p.x, p.y - h, w, h);
    }
    between();
    animate(2);
    if (x1 > 0 && x0 < this.width && y1 > 0 && y0 < this.height) {
      const solid = (x: number, y: number) => drawn.some((d) => opaqueNear(d, x, y));
      this.onObjectDrawn(o, x0, y0, x1 - x0, y1 - y0, solid);
      const tap = this.objectTap(o);
      if (tap) this.addHitBox(x0, y0, x1 - x0, y1 - y0, tap, solid);
    }
    this.drawOnTop(ctx, o, sprite);
    // Stacked child objects from `.mworldpack` (`MpObjManager::DepthSort` 0x2bd50f0 + `CInObject::AddInObject` 0x29f0d68 [S]).
    const kids = o.idx !== undefined ? this.mapChildren.get(o.idx) : undefined;
    if (kids) {
      const lift = (o.lift ?? 0) + sprite.info.top;
      const swap = o.dir % 2 === 0;
      for (const child of kids) {
        const cs = this.sprites.get(child.code, child.dir);
        if (!cs) continue;
        const placedChild: PlacedObject = {
          idx: child.idx,
          code: child.code,
          tx: o.tx + (swap ? child.ty : child.tx),
          ty: o.ty + (swap ? child.tx : child.ty),
          dir: child.dir,
          lift,
        };
        this.drawSprite(ctx, cs, placedChild);
      }
    }
  }

  protected blit(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    flip: boolean,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    if (!flip) {
      ctx.drawImage(img, x, y, w, h);
      return;
    }
    ctx.save();
    ctx.translate(x + w, y);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();
  }

  private depth: { of: SceneObject[]; key: string; flat: SceneObject[]; solid: SceneObject[] } | null = null;

  /**
   * Renders the bare map (backdrop, ground, underlay, flat & solid placed objects — no actors, pets, labels,
   * marks, overlays, or hitboxes) into an offscreen 2D context for 1:1 room preset thumbnails
   * (`RenderTextureCommon::SaveToFileRenderTextureImageFromMap` 0x20fba78).
   */
  protected renderMapSnapshot(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    camX: number,
    camY: number,
    scale: number,
    now = performance.now(),
  ): void {
    const prev = {
      width: this.width,
      height: this.height,
      camX: this.camX,
      camY: this.camY,
      scale: this.scale,
      showActors: this.showActors,
      hitBoxes: this.hitBoxes,
    };
    this.width = w;
    this.height = h;
    this.camX = camX;
    this.camY = camY;
    this.scale = scale;
    this.showActors = false;
    this.hitBoxes = [];
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.drawBackdrop(ctx);
      this.drawGround(ctx);
      this.drawUnderlay(ctx);
      const shownObjects: SceneObject[] = [];
      for (const list of [this.mapRootObjects, this.objects()]) {
        for (const o of list) {
          const s = this.sprites.get(o.code, o.dir);
          if (s) shownObjects.push({ o, s });
        }
      }
      const { flat, solid } = this.inDepth(shownObjects);
      for (const { o, s } of flat) this.drawSprite(ctx, s, o);
      this.drawOnFloor(ctx, now);
      for (const { o, s } of solid) this.drawSprite(ctx, s, o);
    } finally {
      this.width = prev.width;
      this.height = prev.height;
      this.camX = prev.camX;
      this.camY = prev.camY;
      this.scale = prev.scale;
      this.showActors = prev.showActors;
      this.hitBoxes = prev.hitBoxes;
    }
  }

  /** What lies on the ground and what stands on it, each from back to front. Sorted again only when something changed. */
  private inDepth(all: SceneObject[]): { flat: SceneObject[]; solid: SceneObject[] } {
    const was = this.depth;
    const key = [...this.objects()].map((o) => `${o.tx},${o.ty},${o.dir}`).join(';');
    if (was && was.key === key && was.of.length === all.length && all.every((e, i) => e.o === was.of[i].o && e.s === was.of[i].s)) return was;
    const floor = ({ s }: SceneObject) => FLOOR_CATEGORIES.has(s.info.category);
    const box = ({ o, s }: SceneObject) => tileBox(o, s);
    // What people step on is in both: its picture lies under them, what hangs over it (`drawAbove`) has its place among them.
    this.depth = { of: all, key, flat: depthSort(all.filter((e) => floor(e) || !this.isSolid(e.o)), box), solid: depthSort(all.filter((e) => !floor(e)), box) };
    return this.depth;
  }

  private drawScene(ctx: CanvasRenderingContext2D, now: number): void {
    const shownObjects: SceneObject[] = [];
    for (const list of [this.mapRootObjects, this.objects()]) {
      for (const o of list) {
        const s = this.sprites.get(o.code, o.dir);
        if (s) shownObjects.push({ o, s });
      }
    }
    const { flat, solid } = this.inDepth(shownObjects);
    for (const { o, s } of flat) this.drawSprite(ctx, s, o);
    this.drawOnFloor(ctx, now);

    const shown = this.showActors ? [...this.actors.values()].sort((a, b) => b.py - a.py) : [];
    const actors: Array<{ px: number; py: number; on?: PlacedObject; draw: () => void }> = [];
    for (const a of shown) {
      const mount = this.pets.mount(a.aid);
      actors.push({
        px: a.px,
        py: a.py,
        on: a.seat?.on,
        draw: () => {
          if (mount) this.drawPet(ctx, { ...mount, px: a.px, py: a.py }, (lift) => this.drawActor(ctx, a, now, lift, mount.code));
          else this.drawActor(ctx, a, now);
        },
      });
    }
    actors.push(...this.movers(now));
    if (this.showActors) for (const pet of this.pets.loose()) actors.push({ px: pet.px, py: pet.py, draw: () => this.drawPet(ctx, pet) });
    actors.sort((a, b) => b.py - a.py);
    const tiles = new Map(actors.map((a) => [a, this.pxTile(a.px, a.py)]));
    for (const { o, s } of solid) {
      const b = tileBox(o, s);
      const front = this.tilePx(b.x1, b.y1).py;
      // Before the first thing that stands in front of them [S] `MpIObj::GetZValue` 0x2ba5bdc.
      for (let i = 0; i < actors.length; ) {
        const t = tiles.get(actors[i])!;
        const [x, y] = [Math.round(t.tx), Math.round(t.ty)];
        const behind = x <= b.x1 && y <= b.y1 && ((x < b.x0 && y < b.y0) || front < actors[i].py);
        if (behind && !actors[i].on) actors.splice(i, 1)[0].draw();
        else i++;
      }
      if (!this.isSolid(o)) {
        this.drawAbove(ctx, o, now);
        continue;
      }
      const sitter = actors.findIndex((a) => sameThing(a.on, o));
      const boxes: HitBox[] = [];
      this.drawSprite(ctx, s, o, sitter < 0 ? undefined : () => {
        const from = this.hitBoxes.length;
        actors.splice(sitter, 1)[0].draw();
        boxes.push(...this.hitBoxes.splice(from));
      });
      this.hitBoxes.push(...boxes); // a tap reaches the sitter, not the seat
      this.drawAbove(ctx, o, now);
    }
    for (const a of actors) a.draw();
    // Labels stay readable above scenery, as the original's bubble layer does.
    for (const a of shown) this.drawLabels(ctx, a, now);
  }

  /** `NaNonameManager::ShowArrow` 0x1943a00 and 0x19437d4: a hand taps the ground once, or a mark bounces over the thing. */
  private drawMarks(ctx: CanvasRenderingContext2D, now: number): void {
    const show = (set: EffectSet, symbol: string, at: WorldPoint, start: number, loop: boolean) => {
      const p = this.toScreen(at.px, at.py);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      set.draw(ctx, symbol, now - start, loop);
      ctx.restore();
    };
    if (this.tapped) show(this.marks, 'arrow_01', this.tapped, this.tapped.start, false);
    if (this.goal) show(this.marks, 'arrow_02_roop', this.goal, this.goal.start, true);
    if (now < this.busyUntil) {
      const { pt } = this;
      ctx.save();
      ctx.translate(this.width / 2, this.height / 2);
      ctx.scale(pt / 2, pt / 2);
      this.ring.draw(ctx, 'loading', now);
      ctx.restore();
    }
    if (this.sparkle) show(this.gem, '01_patal_vitality', this.sparkle, this.sparkle.start, false);
  }

  /** Where the mark stands over an object: the seat of a chair, else the top of its box. `[I]` for the latter. */
  protected markOver(o: PlacedObject): WorldPoint {
    const c = this.centre(o);
    const info = this.sprites.get(o.code, o.dir)?.info;
    if (!info) return c;
    const corner = interiorCorner(info, c.px, c.py);
    const tiles = info.sizeX + info.sizeY;
    return (
      interiorSeat(info, o.dir, c.px, c.py) ?? { px: corner.left + tiles * 20 + 10, py: corner.bottom + Math.min(info.height, 200) + tiles * 10 }
    );
  }

  /** Runs something a little later, unless the scene is gone by then. */
  private later(ms: number, run: () => void): void {
    setTimeout(() => this.canvas.isConnected && run(), ms);
  }

  /**
   * A tap on a thing with a screen behind it: the avatar sets off, and the screen opens without waiting for it. The
   * original waits for its server there; here nothing has to load, so the walk gets a moment to be seen.
   */
  protected openOnTheWay(at: WorldPoint, over: WorldPoint, open: () => void): void {
    this.walkTo(at, undefined, over);
    this.busyUntil = performance.now() + OPENS_AFTER;
    this.later(OPENS_AFTER, open);
  }

  protected useGem(o: PlacedObject, at: WorldPoint, open: () => void): void {
    this.openOnTheWay(at, this.markOver(o), open);
    this.ringGem(o);
  }

  /** The gem's sound and sparkle [S] `NaWorldStoneInterior::DoInteriorInteraction` 0x1860704. */
  private ringGem(o: PlacedObject): void {
    soundEngine.playSfx('gem');
    const c = this.tilePx(o.tx, o.ty);
    const info = this.sprites.get(o.code, o.dir)?.info;
    if (!info) return;
    // The sparkle has a gem of its own, which covers the standing one when it starts from the object's corner. `[V]` the 30.
    const corner = interiorCorner(info, c.px, c.py);
    this.sparkle = { px: corner.left, py: corner.bottom - 30, start: performance.now() };
  }

  private drawActor(ctx: CanvasRenderingContext2D, actor: IsoActor, now: number, lift = 0, mount = ''): void {
    const p = this.toScreen(actor.px, actor.py);
    const s = this.scale * AVATAR_SCALE;
    const h = AVATAR_HEIGHT * s;
    if (p.x < -h || p.x > this.width + h || p.y < 0 || p.y > this.height + h) return;
    const glad = actor.action?.clip === 'heart_get';
    const ride = mount && `${itemAssetBasePath(mount)}/{rig}_ride_${glad ? 'happy' : 'idle'}_action.avb`;
    const look =
      ride && actor.appearance.animation !== ride
        ? { ...actor.appearance, animation: ride, animationStart: glad ? actor.action!.start : now }
        : actor.appearance;
    this.avatars.setAppearance(look);
    this.avatars.draw(ctx, now, p.x, p.y + lift, s);
    const end = this.avatars.poleEnd;
    actor.poleEnd = end && { x: end.x / this.dpr, y: end.y / this.dpr };
    this.drawOver(ctx, actor, now);
    if (!actor.isLocal) {
      this.addHitBox(p.x - 45 * s, p.y - h, 90 * s, h, () => this.onActorTap(actor));
    }
  }

  /** From the pole to the float, once it is thrown [S] `NaFishingLayer::DrawFishingLine` 0x1dbd36c: a white line. */
  protected drawLine(ctx: CanvasRenderingContext2D, actor: IsoActor | undefined, float: WorldPoint): void {
    if (!actor?.poleEnd || !LINE_OUT.has(actor.pose?.clip ?? '')) return;
    const p = this.toScreen(float.px, float.py);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(actor.poleEnd.x, actor.poleEnd.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  /** CSS px to a point of the original's 320 x 480 screen. */
  protected get pt(): number {
    return Math.max(1.15, Math.min(this.width / 320, this.height / 480, 1.6));
  }

  private badgeArt(path: string): HTMLImageElement | null {
    const hit = this.badges.get(path);
    if (hit !== undefined) return hit;
    this.badges.set(path, null);
    void this.cache.fetchBuffer(`/${path.replace(/^\//, '')}`).then(decodePng).then((img) => this.badges.set(path, img), () => undefined);
    return null;
  }

  /** The name keeps its size on the screen however far the camera is (`NaFixedScale`). */
  private drawName(ctx: CanvasRenderingContext2D, actor: IsoActor, x: number, y: number): void {
    const { pt } = this;
    ctx.font = `700 ${10 * pt}px ${WORLD_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const width = (t: string) => ctx.measureText(t).width;
    const room = 65 * pt;
    let name = actor.name;
    if (width(name) > room) {
      const chars = [...name];
      while (chars.length > 1 && width(`${chars.join('')}...`) > room) chars.pop();
      name = `${chars.join('')}...`;
    }
    const badge = actor.badge ? this.badgeArt(actor.badge) : null;
    if (badge) {
      x += 4 * pt;
      const fit = (15 * pt) / Math.max(badge.naturalWidth, badge.naturalHeight);
      const [w, h] = [badge.naturalWidth * fit, badge.naturalHeight * fit];
      ctx.drawImage(badge, x - width(name) / 2 - 2 * pt - w, y - 2 * pt - h / 2, w, h);
    }
    ctx.fillStyle = '#000';
    ctx.fillText(name, x, y + pt);
    ctx.fillStyle = actor.isLocal ? '#aaff32' : '#fff';
    ctx.fillText(name, x, y);
  }

  private drawLabels(ctx: CanvasRenderingContext2D, actor: IsoActor, now: number): void {
    const p = this.toScreen(actor.px, actor.py);
    if (p.x < -200 || p.x > this.width + 200) return;
    if (this.named) {
      this.drawName(ctx, actor, p.x, p.y + 20 * this.scale);
      const star = actor.came === undefined ? 0 : now - actor.came;
      if (star > 0 && star < 3 * this.gem.duration('05_w_shadow_star')) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(this.scale, this.scale);
        this.gem.draw(ctx, '05_w_shadow_star', star);
        ctx.restore();
      }
    }
    if (actor.bubble) {
      this.drawBubble(ctx, p.x, p.y - (AVATAR_HEIGHT + 8) * this.scale, actor.bubble.text, actor.bubble.whisper);
    }
  }

  /** `WorldChatNormalBubble.plist`: stretched bubble, centred tail, 9 pt bold text. */
  protected drawBubble(ctx: CanvasRenderingContext2D, x: number, tip: number, text: string, whisper = false): void {
    ctx.font = `700 13px ${WORLD_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrapText(text, 190, (t) => ctx.measureText(t).width);
    const w = Math.max(45, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 24);
    const h = Math.max(35, lines.length * 17 + 16);
    const left = Math.max(4, Math.min(this.width - w - 4, x - w / 2));
    const top = tip - h - 11;
    const body = uiImage(whisper ? 'world_bg_chatting_msg_04' : 'world_bg_chatting_msg_02');
    const tail = uiImage(whisper ? 'world_bg_chatting_tail_msg_06' : 'world_bg_chatting_tail_msg_02');
    if (body) {
      if (tail) ctx.drawImage(tail, x - 19, top + h - 5, 35, 18);
      nineSlice(ctx, body, left, top, w, h, 34);
    } else {
      ctx.fillStyle = whisper ? '#ff6d77' : '#ffffff';
      ctx.beginPath();
      ctx.roundRect(left, top, w, h, 14);
      ctx.moveTo(x - 6, top + h - 1);
      ctx.lineTo(x, top + h + 10);
      ctx.lineTo(x + 6, top + h - 1);
      ctx.fill();
    }
    ctx.fillStyle = whisper ? '#ffffff' : '#000000';
    lines.forEach((l, i) => ctx.fillText(l, left + w / 2, top + h / 2 + (i - (lines.length - 1) / 2) * 17));
  }
}

/** Greedy wrap that also breaks scripts without spaces; at most four lines. */
export function wrapText(text: string, max: number, measure: (t: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const part of text.match(/\s+|[\u0e00-\u9fff\uac00-\ud7af]|[^\s\u0e00-\u9fff\uac00-\ud7af]+/g) ?? ['']) {
    let rest = part;
    while (rest) {
      if (measure(line + rest) <= max) {
        line += rest;
        break;
      }
      if (line.trim()) {
        lines.push(line.trim());
        line = '';
        rest = rest.trimStart();
        continue;
      }
      let n = rest.length - 1;
      while (n > 1 && measure(rest.slice(0, n)) > max) n--;
      lines.push(rest.slice(0, Math.max(1, n)));
      rest = rest.slice(Math.max(1, n));
    }
  }
  if (line.trim() || lines.length === 0) lines.push(line.trim());
  return lines.length > 4 ? [...lines.slice(0, 3), `${lines[3]}…`] : lines;
}
