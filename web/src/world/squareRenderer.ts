import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { ACTION_CLIPS, skinNumber } from '../avatar/colors';
import { EffectSet } from '../avatar/effects';
import { NPC_EXCHANGE, NPC_FISH_SHOP, NPC_FISHING_SPOT, NPC_RIDE, RIDE_RACE, type SquareNpc } from '../net/fishing';
import type { SquarePetInfo, SquarePlayer } from '../net/squareWs';
import type { PetLook, PetScene } from './petPack';
import { soundEngine } from '../audio/soundEngine';
import { ballAt, BALL_REACH, KICK_GOAL, NPC_BALL, type Kick } from './ball';
import {
  BILLBOARD_CLIP_BEFORE,
  BILLBOARD_CLIP_HAPPY,
  BILLBOARD_DOT_POS_Y_PT,
  COUNTDOWN_BG_CLIP,
  COUNTDOWN_TZ_OFFSETS,
  FIREWORK_CLIP,
  NewYearCountdownState,
  cityRemainingSec,
  countClipName,
  countSoundName,
  formatCountdownHMS,
  type CountdownTickEffects,
} from './countdown';
import { resolveAssetUrl } from '../net/urls';
import { animationUrl } from '../net/versions';
import { interiorOrigin, type InteriorSprite } from './interior';
import { IsoView, SQUARE_GEM, uiImage, type IsoActor, type PlacedObject } from './isoView';
import { AVATAR_HEIGHT, dir4, tileKey, type Dir4, type TileCoord, type WorldPoint } from './iso';

// Map edge length by theme, used until the pack itself says so.
const MAP_SIZES: Record<number, number> = {
  4: 180, 10: 220, 12: 120, 16: 180, 17: 140, 18: 180, 19: 140, 20: 140, 23: 140, 24: 140, 25: 180, 26: 140, 27: 140,
};

export function themeMapSize(themeId: number): number {
  return MAP_SIZES[themeId] ?? 160;
}

/** Whether a tap on the NPC opens something: a Riding Pet thing only while it shows its bubble, the ball never. */
const opens = (n: SquareNpc): boolean => (n.kind === NPC_RIDE ? n.event !== 0 : n.kind !== NPC_BALL);

export interface SquareRendererCallbacks {
  onActorTap: (actor: IsoActor) => void;
  onWalk: (curPx: number, curPy: number, targetPx: number, targetPy: number, dir: Dir4) => void;
  /** The local hero started an automatic random-idle animation (`BeginStateAction` 0x29d22cc). */
  onAction?: (state: number, dir: Dir4) => void;
  /** The player reached a fishing spot or the bait shop they tapped. */
  onNpc?: (npc: SquareNpc) => void;
  /** The map is here, with its music if it has any. */
  onMusic?: (map: string, ogg: Uint8Array | null) => void;
  /** The yellow gem: the list of Squares. */
  onGem?: () => void;
  /** The player ran to the ball and kicks it. */
  onHighFive?: (aid: string) => void;
  onKick?: (ball: number, at: WorldPoint, dir: Dir4) => void;
  /** The player taps their own riding pet. */
  onRide?: (petId: string, on: boolean) => void;
  onPetTap?: (petId: string) => void;
  /** The player wants to sit or fish, but is on a pet. */
  onRideBlocked?: (petId: string) => void;
}

interface Ball extends WorldPoint {
  serial: number;
  /** How far it is turned; it lies the way it came to rest [S] `NaWorldSoccerBall::EndBallAction` 0x1df275c. */
  turn: number;
  /** Its flight, from the end of the wind-up. */
  kick: { path: Kick; start: number; height: number } | null;
}

/** Clip ids by kick type [S] `NaWorldManager::_ReceiveKickBall_2_0` 0x18dafbc. */
const KICK_ACTIONS = [132, 125, 125, 127, 127];

/** The high five's button in some Squares [S] `NaLogicWorldMap::ShowHifiveAniButton` 0x18760f4. */
const HIGH_FIVE: Readonly<Record<number, string>> = { 10: '23_h_five_disney_r', 11: '23_h_five_disney_r', 22: '39_h_five_caribbean_r', 25: '61_cancam_pparty_hf' };

/** Where to stand to meet somebody, from two tiles to their right [S] `MpPathManager::FindStandTalkTile` 0x2baa5b4; mirrored on the left. */
const BESIDE = [[0, 0], [1, -1], [1, 0], [0, -1], [1, 1], [2, 1], [-1, -1], [-1, -2], [2, 2], [-2, -2]] as const;

/** A float drawn at its place in the water. */
interface Float {
  at: WorldPoint;
  symbol: string;
  start: number;
}

/** Symbols that play once and stay on their last frame or vanish. */
const ONE_SHOT = new Set(['float_casting', '15_success_water']);

/** The lure sign of the original's fishing shop. */
let sign: HTMLImageElement | null = null;
function marker(): HTMLImageElement | null {
  if (!sign) {
    sign = new Image();
    sign.src = '/ui_assets/UIImage_hd/btn_yellow_fishingshop.png';
  }
  return sign.complete && sign.naturalWidth > 0 ? sign : null;
}

export class SquareRenderer extends IsoView {
  private readonly cb: SquareRendererCallbacks;
  private readonly petInfo = new Map<string, SquarePetInfo>();
  private whisperPartner = '';
  private npcs: SquareNpc[] = [];
  private readonly floats = new Map<string, Float>();
  private readonly fishing = new EffectSet(this.cache, () => this.cdnHost, 'fish.aniproj', 'fish/');
  private readonly signs = new EffectSet(this.cache, () => this.cdnHost, 'world_icon.aniproj', 'world_icon/');
  private readonly icons = new EffectSet(this.cache, () => this.cdnHost, 'icon_effect.aniproj', 'icon_effect/');
  private readonly cheers = new EffectSet(this.cache, () => this.cdnHost, 'avatar_effect/avef_cti.aniproj', 'avatar_effect/');
  private readonly anniversary = new EffectSet(this.cache, () => this.cdnHost, '3rd_anniversary.aniproj', '3rd_anniversary/');
  private readonly fireworks = new EffectSet(this.cache, () => this.cdnHost, 'firework_3rd_hny.aniproj', 'firework_3rd_hny/');
  private readonly countdown = new NewYearCountdownState();
  private readonly pictures = new Map<string, HTMLImageElement>();
  private ball: Ball | null = null;
  private theme = 0;
  private scored: { aid: string; start: number } | null = null;

  constructor(canvas: HTMLCanvasElement, cb: SquareRendererCallbacks) {
    super(canvas);
    this.cb = cb;
    this.mapSize = 160;
  }

  setLocalAid(aid: string): void {
    this.localAid = aid;
  }

  setWhisperPartner(aid: string): void {
    this.whisperPartner = aid;
  }

  /** Clears actors, pets, NPCs and transient effects when leaving or switching Squares [S] `ClearWorldMapSquareToSquare` 0x1879cb0. */
  clearWorld(): void {
    this.resetActors();
    this.petInfo.clear();
    this.floats.clear();
    this.asked.clear();
    this.scored = null;
    this.whisperPartner = '';
    this.npcs = [];
    this.ball = null;
    if (this.countdown.reset().hadFireworks) {
      soundEngine.stopEventSound();
      soundEngine.resumeBgm();
    }
    this.setZoom(1);
  }

  override destroy(): void {
    if (this.countdown.reset().hadFireworks) {
      soundEngine.stopEventSound();
      soundEngine.resumeBgm();
    }
    super.destroy();
  }

  loadSquareMap(themeId: number, mapFile: string): void {
    this.mapSize = themeMapSize(themeId);
    this.theme = themeId;
    const stem = mapFile.replace(/\.mworldpack$/i, '');
    const done = () => this.cb.onMusic?.(stem, this.mapMusic);
    if (stem) void this.loadMap('world', stem).then(() => stem === this.loadedMap && done());
    else done();
  }

  setNpcs(npcs: SquareNpc[]): void {
    this.npcs = npcs;
    this.floats.clear();
    const ball = npcs.find((n) => n.kind === NPC_BALL);
    this.ball = ball ? { serial: ball.serial, px: ball.px, py: ball.py, turn: 0, kick: null } : null;
    if (ball) this.readyKicks();
    if (this.countdown.applyNpcs(npcs)) this.preloadCountdownAssets();
  }

  /** Applies live `rc_notify_npc_update` (44) entries in order (including back-to-back resync updates). */
  updateNpcs(npcs: SquareNpc[]): void {
    if (this.countdown.applyNpcs(npcs)) this.preloadCountdownAssets();
  }

  /** Handles `rc_notify_begin_event` (37): countdown overlay (`9`) or New Year fireworks (`4`). */
  beginEvent(eventType: number, soundName: string): void {
    this.preloadCountdownAssets();
    this.applyCountdownEffects(this.countdown.beginEvent(eventType, soundName));
  }

  /** Handles `rc_notify_end_event` (38): tears down countdown (`9`) or fireworks (`4`) and resumes BGM. */
  endEvent(eventType: number): void {
    this.applyCountdownEffects(this.countdown.endEvent(eventType));
  }

  private preloadCountdownAssets(): void {
    this.anniversary.ready([BILLBOARD_CLIP_BEFORE, BILLBOARD_CLIP_HAPPY]);
    this.fireworks.ready([
      COUNTDOWN_BG_CLIP,
      FIREWORK_CLIP,
      ...Array.from({ length: 10 }, (_, i) => countClipName(i + 1)),
    ]);
    uiImage('square_event3_city');
    uiImage('square_event3_dot');
    uiImage('square_event3_num');
  }

  private applyCountdownEffects(fx: CountdownTickEffects): void {
    if (fx.countNumber !== undefined) {
      soundEngine.playNamedSfx(countSoundName(fx.countNumber));
    }
    if (fx.startFireworksSound !== undefined) {
      soundEngine.pauseBgm();
      soundEngine.playEventSound(fx.startFireworksSound);
    }
    if (fx.stopFireworks) {
      soundEngine.stopEventSound();
      soundEngine.resumeBgm();
    }
  }

  /** Paints a player's head and shoulders into a round picture. */
  drawFace(aid: string, canvas: HTMLCanvasElement): void {
    const look = this.actors.get(aid)?.appearance;
    const ctx = canvas.getContext('2d');
    if (!look || !ctx) return;
    ctx.fillStyle = '#e0dfe6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const s = canvas.width / 150;
    this.avatars.setAppearance({ ...look, animation: 'idle', animationStart: 0, back: false, facingRight: true });
    this.avatars.draw(ctx, 0, canvas.width / 2, canvas.height + 67 * s, s);
  }

  /** Those the player can still give a high five; the view keeps the list. */
  highFives: ReadonlySet<string> = new Set();
  /** Tapped, when it was tapped, and whether the server has been asked (`NaAniButton::AttachLoadingAni` 0x20c3af0). */
  private readonly asked = new Map<string, { sent: boolean; touchedAt: number }>();

  /** Goes to stand beside a player, then asks for the high five [S] `NaLogicWorldMap::TouchedHifiveAniButton` 0x18eeca8. */
  highFive(aid: string): void {
    const [me, other] = [this.actors.get(this.localAid), this.actors.get(aid)];
    if (!me || !other || this.asked.has(aid)) return;
    const touchedAt = performance.now();
    const t = this.pxTile(other.px, other.py);
    const blocked = this.blockedNow();
    for (const a of this.actors.values()) if (a !== me) blocked.add(tileKey(Math.round(this.pxTile(a.px, a.py).tx), Math.round(this.pxTile(a.px, a.py).ty)));
    const right = me.px >= other.px;
    const beside = BESIDE.map(([x, y]) => (right ? { tx: t.tx + 2 + x, ty: t.ty - 2 + y } : { tx: t.tx - 2 + y, ty: t.ty + 2 + x }))
      .find((c) => !blocked.has(tileKey(Math.round(c.tx), Math.round(c.ty))));
    this.walkTo(beside ? this.tilePx(beside.tx, beside.ty) : other, () => {
      this.asked.set(aid, { sent: true, touchedAt });
      this.cb.onHighFive?.(aid);
    }, other);
    if (!this.asked.has(aid)) this.asked.set(aid, { sent: false, touchedAt });
  }

  override walkTo(target: WorldPoint, onArrive?: () => void, over?: WorldPoint): void {
    for (const [aid, state] of this.asked) if (!state.sent) this.asked.delete(aid); // `ClearHifiveMeetState` 0x1869ed0
    super.walkTo(target, onArrive, over);
  }

  /** The server's answer: the two turn to each other and clap hands, seen from the front. */
  highFived(from: string, to: string, ok: boolean): void {
    this.asked.delete(to);
    const [a, b] = [this.actors.get(from), this.actors.get(to)];
    if (!ok || !a || !b) return;
    for (const [x, y] of [[a, b], [b, a]]) {
      const dir = dir4(y.px - x.px, y.py - x.py);
      x.dir = dir === 1 ? 0 : dir === 2 ? 3 : dir;
      this.playAction(x.aid, 89);
    }
  }

  /**
   * 1:1 `NaLogicWorldMap::ShowHifiveAniButton` (0x18760f4) + `NaAniButton::AttachLoadingAni` (0x20c3af0 [S]):
   * the High Five bubble stays visible with its tap squeeze bounce while `19_prograss` spins on top of it.
   */
  private drawHighFives(ctx: CanvasRenderingContext2D, now: number): void {
    const busy = (a?: IsoActor) => !a || Boolean(a.pose && !a.seat && !a.pose.cancelOnMove);
    if (busy(this.actors.get(this.localAid))) return;
    const size = this.scale / this.zoom; // the same on the screen however far the map is
    const symbol = HIGH_FIVE[this.theme] ?? '01_h_five_r';
    for (const aid of this.highFives) {
      const actor = this.actors.get(aid);
      if (!actor || busy(actor)) continue;
      const pending = this.asked.get(aid);
      this.drawAniButton(
        ctx,
        this.signs,
        symbol,
        now,
        actor,
        size,
        pending
          ? undefined
          : () => {
              soundEngine.playSfx('click');
              this.highFive(aid);
            },
        pending ? { touchedAt: pending.touchedAt, loading: { set: this.icons, startedAt: pending.touchedAt } } : undefined,
      );
    }
  }

  /** Somebody kicked the ball. */
  kickBall(path: Kick): void {
    const actor = this.actors.get(path.aid);
    if (!this.ball || !actor || path.path.length === 0) return;
    actor.route = [];
    const action = KICK_ACTIONS[path.type] ?? 125;
    this.playAction(path.aid, action);
    // Message 12383 at the end of the wind-up sends the ball off [S] `_ReceiveKickBall_2_0`.
    const windUp = this.avatars.clipDuration(actor.appearance.animal, ACTION_CLIPS[action], actor.appearance.back) ?? 0.2;
    Object.assign(this.ball, path.from, { kick: { path, start: performance.now() + windUp * 1000, height: 50 + Math.random() * 30 } });
  }

  /** Has the clips of a kick at hand before the first one. */
  private readyKicks(): void {
    for (const animal of [false, true])
      for (const back of [false, true])
        for (const clip of ['w_pass_r', 'w_pass', 'w_shoot_r', 'w_shoot', 'w_pass_miss']) this.avatars.clipDuration(animal, clip, back);
  }

  /** The server puts the ball back, for example after a goal. */
  placeBall(serial: number, at: WorldPoint): void {
    if (this.ball?.serial === serial) Object.assign(this.ball, at, { kick: null });
  }

  /** Stands the local avatar on its pet at the start of the race track. */
  mountRacer(me: SquarePlayer, pet: string, start: TileCoord): void {
    this.actors.clear();
    this.upsertPlayer({ ...me, pet: null, ...this.tilePx(start.tx, start.ty) });
    const actor = this.actors.get(me.aid)!;
    Object.assign(actor, this.tilePx(start.tx, start.ty), { dir: 0, route: [] });
    this.setPet(me.aid, { id: 'race', code: pet, riding: true });
    this.recenter();
  }

  /** Runs straight to a tile, whatever is in the way. */
  race(finish: TileCoord, speed: number): void {
    const me = this.actors.get(this.localAid);
    if (me) Object.assign(me, { route: [this.tilePx(finish.tx, finish.ty)], speed });
  }

  /** Where the local avatar is, in world px and in tiles. */
  get racer(): (WorldPoint & TileCoord & { dir: Dir4; running: boolean }) | null {
    const me = this.actors.get(this.localAid);
    return me ? { px: me.px, py: me.py, dir: me.dir, running: me.route.length > 0, ...this.pxTile(me.px, me.py) } : null;
  }

  /** Puts an avatar in a fishing pose at `spot`, facing the water; null stands it up. */
  setFisher(aid: string, clip: string | null, spot?: WorldPoint): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    if (!clip) {
      actor.pose = null;
      this.floats.delete(aid);
      return;
    }
    if (spot) {
      actor.route = [];
      actor.px = spot.px;
      actor.py = spot.py;
    }
    const water = this.waterFrom(actor);
    // The clips exist as front views only: directions 0 and 3.
    actor.dir = dir4(water.px - actor.px, -1);
    actor.pose = { clip, start: performance.now() };
  }

  setFloat(aid: string, symbol: string | null): void {
    const actor = this.actors.get(aid);
    if (!symbol || !actor) this.floats.delete(aid);
    else this.floats.set(aid, { at: this.waterFrom(actor), symbol, start: performance.now() });
  }

  /** Someone else's status: they sit and wait with their float out, or stand up. */
  setBusy(aid: string, fishing: boolean): void {
    if (aid === this.localAid) return;
    this.setFisher(aid, fishing ? 'fish_wait' : null);
    this.setFloat(aid, fishing ? '02_float_ready' : null);
  }

  // The server names no water. `[I]`: the closest tile nobody can stand on in the lower half of the view, three to six
  // tiles away, else three tiles straight ahead.
  private waterFrom(from: WorldPoint): WorldPoint {
    const t = this.pxTile(from.px, from.py);
    // Blocked tiles under the map's furniture are no water.
    const taken = new Set(this.mapObjects.map((o) => tileKey(Math.round(o.tx), Math.round(o.ty))));
    let best: WorldPoint | null = null;
    let bestAt = Infinity;
    for (let dx = -6; dx <= 6; dx++) {
      for (let dy = -6; dy <= 6; dy++) {
        const far = Math.hypot(dx, dy);
        const x = Math.round(t.tx) + dx;
        const y = Math.round(t.ty) + dy;
        if (far < 3 || far >= bestAt || !this.blocked.has(tileKey(x, y)) || taken.has(tileKey(x, y))) continue;
        const p = this.tilePx(x, y);
        if (p.py > from.py) continue;
        best = p;
        bestAt = far;
      }
    }
    return best ?? { px: from.px + 110, py: from.py - 55 };
  }

  protected override onGroundTap(world: WorldPoint): boolean {
    this.applyCountdownEffects(this.countdown.tick());
    if (this.countdown.countdownActive) return true;
    const near = this.npcs.find((n) => opens(n) && Math.abs(n.px - world.px) < 45 && Math.abs(n.py - world.py) < 28);
    if (!near || !this.cb.onNpc) return false;
    this.approach(near);
    return true;
  }

  private approach(npc: SquareNpc, over: WorldPoint = npc): void {
    this.walkTo({ px: npc.px, py: npc.py }, () => {
      const me = this.actors.get(this.localAid);
      // The disc itself is blocked, so the path ends beside it; the last step onto it is for the others to see.
      if (npc.kind === NPC_FISHING_SPOT && this.blockedByRide()) return;
      if (me && npc.kind === NPC_FISHING_SPOT) this.cb.onWalk(me.px, me.py, npc.px, npc.py, dir4(npc.px - me.px, npc.py - me.py));
      this.cb.onNpc?.(npc);
    }, over);
  }

  protected override onHeroRandomIdle(state: number, dir: Dir4): void {
    this.cb.onAction?.(state, dir);
  }

  protected override objectTap(o: PlacedObject): (() => void) | undefined {
    const me = this.actors.get(this.localAid);
    if (me?.pose && !me.seat && !me.pose.cancelOnMove) return undefined; // fishing
    if (o.code === SQUARE_GEM && this.cb.onGem) {
      const open = this.cb.onGem;
      const c = this.tilePx(o.tx, o.ty);
      return () => this.useGem(o, { px: c.px, py: c.py - 40 }, open);
    }
    if (!this.cb.onNpc) return super.objectTap(o);
    const at = this.tilePx(o.tx, o.ty);
    const npc = this.npcs.find((n) => n.kind === NPC_FISHING_SPOT && Math.abs(n.px - at.px) < 45 && Math.abs(n.py - at.py) < 28);
    return npc ? () => this.approach(npc, this.markOver(o)) : super.objectTap(o);
  }

  protected override drawOnFloor(ctx: CanvasRenderingContext2D, now: number): void {
    for (const f of this.floats.values()) {
      const p = this.toScreen(f.at.px, f.at.py);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      this.fishing.draw(ctx, f.symbol, now - f.start, !ONE_SHOT.has(f.symbol));
      ctx.restore();
    }
  }

  private picture(name: string): HTMLImageElement | null {
    let img = this.pictures.get(name);
    if (!img) {
      img = new Image();
      img.src = resolveAssetUrl(animationUrl(`power_shoot/${name}.png`), this.cdnHost);
      this.pictures.set(name, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  protected override movers(now: number): Array<WorldPoint & { draw: () => void }> {
    const ball = this.ball;
    if (!ball) return [];
    let height = 0;
    let spin = 0;
    if (ball.kick && now >= ball.kick.start) {
      const { path, start, height: lift } = ball.kick;
      const pose = ballAt(path, now - start, lift);
      ({ px: ball.px, py: ball.py, height, spin } = pose);
      if (pose.done) {
        ball.kick = null;
        ball.turn = (ball.turn + spin) % 360;
        spin = 0;
        if (path.type === KICK_GOAL) this.cheer(path.aid, now);
      }
    }
    return [{ px: ball.px, py: ball.py, draw: () => this.drawBall(ball, height, spin) }];
  }

  private drawBall(ball: Ball, height: number, spin: number): void {
    const { ctx, scale } = this;
    const p = this.toScreen(ball.px, ball.py);
    const shadow = this.picture('w_ball_shadow');
    if (shadow) ctx.drawImage(shadow, p.x - 24.5 * scale, p.y - 12 * scale, 49 * scale, 24 * scale);
    const img = this.picture('w_ball');
    if (!img) return;
    ctx.save();
    ctx.translate(p.x, p.y - (height + 22) * scale);
    ctx.rotate(((ball.turn + spin) * Math.PI) / 180);
    ctx.drawImage(img, -25.5 * scale, -25.5 * scale, 51 * scale, 51 * scale);
    ctx.restore();
    const localPose = this.actors.get(this.localAid)?.pose;
    if (ball.kick || (localPose && !localPose.cancelOnMove)) return;
    const reach = BALL_REACH * scale;
    this.addHitBox(p.x - reach, p.y - reach, 2 * reach, 2 * reach, () => {
      this.walkTo(ball, () => {
        const me = this.actors.get(this.localAid);
        // Someone else may have been faster.
        if (me && !ball.kick && Math.hypot(me.px - ball.px, me.py - ball.py) < 2 * BALL_REACH) this.cb.onKick?.(ball.serial, me, me.dir);
      }, ball);
    });
  }

  /** `NaWorldManager::_SoccerGoalEvent_2_0` 0x18db30c: the scorer celebrates. */
  private cheer(aid: string, now: number): void {
    this.scored = { aid, start: now };
    soundEngine.playSfx('goal');
    this.playAction(aid, 133 + Math.floor(Math.random() * 3));
  }

  protected override drawOnTop(ctx: CanvasRenderingContext2D, o: PlacedObject, s: InteriorSprite): void {
    const bb = this.countdown.billboard;
    if (!bb || o.code !== bb.interiorCode) return;
    const layer0 = s.layers.find((l) => l.layer === 0) ?? s.layers[0];
    if (!layer0) return;

    const base = this.tilePx(o.tx, o.ty);
    const at = interiorOrigin(s.info, o.dir, layer0.layer, base.px, base.py + (o.lift ?? 0));
    const bl = this.toScreen(at.left, at.bottom);
    const imgW = layer0.img.naturalWidth;
    const imgH = layer0.img.naturalHeight;
    const sw = imgW * this.scale;
    const sh = imgH * this.scale;
    if (bl.x > this.width || bl.x + sw < 0 || bl.y < 0 || bl.y - sh > this.height) return;

    // 1:1 `NaWorldEventManager::AttachTimeSquareDisplay2` (0x1e52790) + `NaWorldTimerDisplay::InitObject2` (0x1e5244c [S]):
    // `CUIBaseLayer` anchored at bottom-left of layer 0 with `contentSize = (imgW, imgH - 50)`, `UIContentsFactor = 2.0`.
    const boxH = imgH - 50;
    const cx = bl.x + (imgW / 2) * this.scale;
    const cy = bl.y - (boxH / 2) * this.scale;
    const now = performance.now();

    if (bb.status === 0 || bb.status === 2) {
      // `square_event_2016.plist` `L_ANI`: `coordi=4, posX=-1pt (-2px), posY=4pt (+8px y-up)`.
      const clip = bb.status === 0 ? BILLBOARD_CLIP_BEFORE : BILLBOARD_CLIP_HAPPY;
      ctx.save();
      ctx.translate(cx - 2 * this.scale, cy - 8 * this.scale);
      ctx.scale(this.scale, this.scale);
      this.anniversary.draw(ctx, clip, Math.max(0, now - bb.statusStartedAt), true);
      ctx.restore();
      return;
    }

    if (bb.status === 1) {
      const cityImg = uiImage('square_event3_city');
      const dotImg = uiImage('square_event3_dot');
      const numImg = uiImage('square_event3_num');
      if (cityImg) {
        const cw = cityImg.naturalWidth * this.scale;
        const ch = cityImg.naturalHeight * this.scale;
        ctx.drawImage(cityImg, cx - cw / 2, cy - ch / 2, cw, ch);
      }
      const syncedNowSec = this.countdown.syncedServerNowSec();
      const dotW = dotImg ? dotImg.naturalWidth : 400;
      const dotH = dotImg ? dotImg.naturalHeight : 100;
      const glyphW = numImg ? numImg.naturalWidth / 10 : 45;
      const glyphH = numImg ? numImg.naturalHeight : 100;
      const drawTwoDigits = (digits: string, leftX: number, topY: number) => {
        if (!numImg) return;
        for (let k = 0; k < 2; k++) {
          const d = digits.charCodeAt(k) - 48;
          if (d < 0 || d > 9) continue;
          ctx.drawImage(
            numImg,
            d * glyphW,
            0,
            glyphW,
            glyphH,
            leftX + k * glyphW * this.scale,
            topY,
            glyphW * this.scale,
            glyphH * this.scale,
          );
        }
      };

      for (let i = 0; i < COUNTDOWN_TZ_OFFSETS.length; i++) {
        const rem = cityRemainingSec(bb.targetTimeSec, syncedNowSec, COUNTDOWN_TZ_OFFSETS[i]);
        const { hh, mm, ss } = formatCountdownHMS(rem);
        // `square_event_2016.plist` `IMG_DOT1..4`: `coordi=4`, `posY = [142, 52, -37, -127]` pt (* 2 world px y-up).
        const ry = cy - BILLBOARD_DOT_POS_Y_PT[i] * 2 * this.scale;
        const rowLeft = cx - (dotW / 2) * this.scale;
        const rowTop = ry - (dotH / 2) * this.scale;
        if (dotImg) {
          ctx.drawImage(dotImg, rowLeft, rowTop, dotW * this.scale, dotH * this.scale);
        }
        // `IMGNUM_H` (`coordi=3, posX=13.5pt=27px`), `IMGNUM_M` (`coordi=4, posX=0.5pt=1px`), `IMGNUM_S` (`coordi=5, posX=13.5pt=27px`).
        const digitTop = ry - (glyphH / 2) * this.scale;
        drawTwoDigits(hh, rowLeft + 27 * this.scale, digitTop);
        drawTwoDigits(mm, cx + (1 - glyphW) * this.scale, digitTop);
        drawTwoDigits(ss, rowLeft + (dotW - 27 - 2 * glyphW) * this.scale, digitTop);
      }
    }
  }

  protected override drawOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    this.applyCountdownEffects(this.countdown.tick(Date.now(), now));
    const scorer = this.scored && this.actors.get(this.scored.aid);
    if (this.scored && scorer) {
      const p = this.toScreen(scorer.px, scorer.py + 300);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      this.cheers.draw(ctx, '24_worldcup_goal', now - this.scored.start, false);
      ctx.restore();
    }
    for (const [aid, f] of this.floats) this.drawLine(ctx, this.actors.get(aid), f.at);
    for (const n of this.npcs) {
      if (n.kind !== NPC_RIDE || !n.event) continue;
      const p = this.toScreen(n.px, n.py + AVATAR_HEIGHT);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      this.signs.draw(ctx, n.event === RIDE_RACE ? '77_pet_minigame_r' : '78_pet_exchange_r', now);
      ctx.restore();
      const r = 60 * this.scale;
      this.addHitBox(p.x - r, p.y - r, 2 * r, 2 * r, () => this.approach(n));
    }
    this.drawHighFives(ctx, now);
    // Over the one the player whispers with [S] `NaWorldChatLayer::AddWhisperingAnimation` 0x1afda40.
    const partner = this.actors.get(this.whisperPartner);
    if (partner) {
      const p = this.toScreen(partner.px, partner.py + (partner.appearance.animal ? 185 : 230));
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(this.scale, this.scale);
      this.signs.draw(ctx, '06_chat_noti', now);
      ctx.restore();
    }
    const size = 36;
    for (const n of this.npcs) {
      if (n.kind !== NPC_FISH_SHOP && n.kind !== NPC_EXCHANGE) continue; // these two have no figure on the map
      const img = n.kind === NPC_EXCHANGE ? uiImage('fishing_exchangeoffice_fishcoin_m') : marker();
      const p = this.toScreen(n.px, n.py);
      if (!img || p.x < -size || p.x > this.width + size || p.y < 0 || p.y > this.height + 80) continue;
      const localPose = this.actors.get(this.localAid)?.pose;
      if (localPose && !localPose.cancelOnMove) continue;
      const y = p.y - 34 - 14 * (1 + Math.sin(now / 320) * 0.2);
      ctx.drawImage(img, p.x - size / 2, y - size / 2, size, size);
      this.addHitBox(p.x - 24, y - 24, 48, 48, () => this.approach(n));
    }
    this.drawNewYearOverlay(ctx, now);
  }

  /**
   * 1:1 `NaCountDownLayer` (`0x1df5c38`/`0x1ed687c`) & `NaFireworkLayer` (`0x1df56ec` [S]):
   * draws looping `07_count_bg_ef`, per-second `06_count_10..01`, and one-shot `05_firework_2016` centered on screen.
   */
  private drawNewYearOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    if (!this.countdown.countdownActive && !this.countdown.fireworksActive) return;
    const cx = this.width / 2;
    const cy = this.height / 2;
    const coverScale = Math.max(this.width / 640, this.height / 1136);
    const fitScale = Math.min(this.width / 640, this.height / 960);

    if (this.countdown.countdownActive) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(coverScale, coverScale);
      this.fireworks.draw(ctx, COUNTDOWN_BG_CLIP, Math.max(0, now - this.countdown.countdownStartedAt), true);
      ctx.restore();

      if (this.countdown.countAnim) {
        const { num, startAt } = this.countdown.countAnim;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(fitScale, fitScale);
        this.fireworks.draw(ctx, countClipName(num), Math.max(0, now - startAt), false);
        ctx.restore();
      }
    }

    if (this.countdown.fireworksActive) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(fitScale, fitScale);
      this.fireworks.draw(ctx, FIREWORK_CLIP, Math.max(0, now - this.countdown.fireworksStartedAt), false, {
        image: 'ms_bg_black.png',
        w: this.width / fitScale,
        h: this.height / fitScale,
      });
      ctx.restore();
    }
  }

  private circle = false;

  loadCircleMap(stem: string): void {
    this.circle = true;
    void this.loadMap('circle', stem);
  }

  setRoster(players: SquarePlayer[]): void {
    // Full room join snapshot: replace every actor and pet from any prior Square so server spawn coordinates always apply
    // [S] `NaWorldManager::_ClearWorldCommon` 0x1879b70 + `AddHeroToWorld_2_0` 0x18fe9cc.
    this.resetActors();
    this.petInfo.clear();
    this.floats.clear();
    this.asked.clear();
    this.scored = null;
    for (const p of players) this.upsertPlayer(p);
    this.recenter();
  }

  upsertPlayer(p: SquarePlayer): void {
    const appearance: AvatarAppearance = {
      animal: p.gender === 'ANIMAL',
      skin: skinNumber(p.skin),
      items: p.itemCodes.map((code) => ({ code })),
    };
    const actor = this.putActor(p.aid, p.name, appearance, p, true);
    actor.dir = (p.dir & 3) as Dir4;
    actor.badge = p.badgeIcon;
    if (p.pet) this.petInfo.set(p.aid, p.pet);
    else this.petInfo.delete(p.aid);
    this.showPet(p.aid);
  }

  removePlayer(aid: string, force = false): void {
    if (aid === this.localAid && !force) return;
    this.floats.delete(aid);
    this.actors.delete(aid);
    this.petInfo.delete(aid);
  }

  moveRemotePlayer(aid: string, px: number, py: number): void {
    this.moveActor(aid, { px, py });
  }

  petOf(aid: string): SquarePetInfo | undefined {
    return this.petInfo.get(aid);
  }

  updatePetRide(aid: string, petId: number, rideState: number): void {
    const pet = this.petInfo.get(aid);
    if (pet?.id !== petId) return;
    this.petInfo.set(aid, { ...pet, rideState });
    this.showPet(aid);
  }

  /** Riding is for pets of this category [S] `NaPetRideManager::IsRideableCategory` 0x21128d0. */
  private showPet(aid: string): void {
    const pet = this.petInfo.get(aid);
    this.setPet(aid, pet ? { id: String(pet.id), code: pet.code, riding: pet.rideState !== 0, rideable: pet.category === 'URIDE' } : null);
  }

  /** Every game runs the pets of a Square itself and heeds no word of the others [S] `_AddPetToWorld` 0x18f966c. */
  protected override petScene(): Partial<PetScene> {
    return { rate: 1.4 };
  }

  protected override onRide(pet: PetLook, on: boolean): void {
    this.cb.onRide?.(pet.id, on);
  }

  protected override onPetTap(pet: PetLook): void {
    this.cb.onPetTap?.(pet.id);
  }

  protected override onRideBlocked(pet: PetLook): void {
    this.cb.onRideBlocked?.(pet.id);
  }

  protected override onSegment(from: IsoActor, to: WorldPoint, dir: Dir4): void {
    this.cb.onWalk(from.px, from.py, to.px, to.py, dir);
  }

  protected override onActorTap(actor: IsoActor): void {
    this.cb.onActorTap(actor);
  }

  protected override get named(): boolean {
    return true;
  }

  protected fallbackTile(tx: number, ty: number): string | null {
    return (tx + ty) % 2 ? '#dfe7f1' : '#eaf0f7';
  }

  protected drawBackdrop(ctx: CanvasRenderingContext2D): void {
    // [S] `NaLogicWorldMap::Initialize` 0x186e610, `NaSceneCircleRoom::MsgProc` 0x2628ce8.
    ctx.fillStyle = this.circle ? this.beyond('rgb(89, 85, 79)') : 'rgb(162, 194, 49)';
    ctx.fillRect(0, 0, this.width, this.height);
  }
}
