import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
import { EffectSet } from '../avatar/effects';
import { NPC_EXCHANGE, NPC_FISH_SHOP, NPC_FISHING_SPOT, type SquareNpc } from '../net/fishing';
import type { SquarePetInfo, SquarePlayer } from '../net/squareWs';
import { IsoView, SQUARE_GEM, uiImage, type IsoActor, type PlacedObject } from './isoView';
import { dir4, tileKey, type Dir4, type WorldPoint } from './iso';

// Map edge length by theme, used until the pack itself says so.
const MAP_SIZES: Record<number, number> = {
  4: 180, 10: 220, 12: 120, 16: 180, 17: 140, 18: 180, 19: 140, 20: 140, 23: 140, 24: 140, 25: 180, 26: 140, 27: 140,
};

export function themeMapSize(themeId: number): number {
  return MAP_SIZES[themeId] ?? 160;
}

export interface SquareRendererCallbacks {
  onActorTap: (actor: IsoActor) => void;
  onWalk: (curPx: number, curPy: number, targetPx: number, targetPy: number, dir: Dir4) => void;
  /** The player reached a fishing spot or the bait shop they tapped. */
  onNpc?: (npc: SquareNpc) => void;
  /** The yellow gem: the list of Squares. */
  onGem?: () => void;
}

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
  private readonly pets = new Map<string, SquarePetInfo>();
  private highFive = new Set<string>();
  private whisperPartner = '';
  private npcs: SquareNpc[] = [];
  private readonly floats = new Map<string, Float>();
  private readonly fishing = new EffectSet(this.cache, () => this.cdnHost, 'fish.aniproj', 'fish/');

  constructor(canvas: HTMLCanvasElement, cb: SquareRendererCallbacks) {
    super(canvas);
    this.cb = cb;
    this.mapSize = 160;
  }

  setLocalAid(aid: string): void {
    this.localAid = aid;
  }

  setHighFiveTargets(targets: Iterable<string>): void {
    this.highFive = new Set(targets);
  }

  setWhisperPartner(aid: string): void {
    this.whisperPartner = aid;
  }

  loadSquareMap(themeId: number, mapFile: string): void {
    this.mapSize = themeMapSize(themeId);
    const stem = mapFile.replace(/\.mworldpack$/i, '');
    if (stem) void this.loadMap('world', stem);
  }

  setNpcs(npcs: SquareNpc[]): void {
    this.npcs = npcs;
    this.floats.clear();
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
    const near = this.npcs.find((n) => Math.abs(n.px - world.px) < 45 && Math.abs(n.py - world.py) < 28);
    if (!near || !this.cb.onNpc) return false;
    this.approach(near);
    return true;
  }

  private approach(npc: SquareNpc, over: WorldPoint = npc): void {
    this.walkTo({ px: npc.px, py: npc.py }, () => {
      const me = this.actors.get(this.localAid);
      // The disc itself is blocked, so the path ends beside it; the last step onto it is for the others to see.
      if (me && npc.kind === NPC_FISHING_SPOT) this.cb.onWalk(me.px, me.py, npc.px, npc.py, dir4(npc.px - me.px, npc.py - me.py));
      this.cb.onNpc?.(npc);
    }, over);
  }

  protected override objectTap(o: PlacedObject): (() => void) | undefined {
    if (this.actors.get(this.localAid)?.pose) return undefined;
    if (o.code === SQUARE_GEM && this.cb.onGem) {
      const open = this.cb.onGem;
      const c = this.tilePx(o.tx, o.ty);
      return () => this.useGem(o, { px: c.px, py: c.py - 40 }, open);
    }
    if (!this.cb.onNpc) return undefined;
    const at = this.tilePx(o.tx, o.ty);
    const npc = this.npcs.find((n) => n.kind === NPC_FISHING_SPOT && Math.abs(n.px - at.px) < 45 && Math.abs(n.py - at.py) < 28);
    return npc && (() => this.approach(npc, this.markOver(o)));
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

  protected override drawOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    const size = 36;
    for (const n of this.npcs) {
      if (n.kind !== NPC_FISH_SHOP && n.kind !== NPC_EXCHANGE) continue; // these two have no figure on the map
      const img = n.kind === NPC_EXCHANGE ? uiImage('fishing_exchangeoffice_fishcoin_m') : marker();
      const p = this.toScreen(n.px, n.py);
      if (!img || p.x < -size || p.x > this.width + size || p.y < 0 || p.y > this.height + 80) continue;
      if (this.actors.get(this.localAid)?.pose) continue;
      const y = p.y - 34 - 14 * (1 + Math.sin(now / 320) * 0.2);
      ctx.drawImage(img, p.x - size / 2, y - size / 2, size, size);
      this.addHitBox(p.x - 24, y - 24, 48, 48, () => this.approach(n));
    }
  }

  loadCircleMap(stem: string): void {
    void this.loadMap('circle', stem);
  }

  setRoster(players: SquarePlayer[]): void {
    const keep = new Set(players.map((p) => p.aid));
    for (const aid of [...this.actors.keys()]) if (!keep.has(aid)) this.removePlayer(aid, true);
    for (const p of players) this.upsertPlayer(p);
    this.recenter();
  }

  upsertPlayer(p: SquarePlayer): void {
    const appearance: AvatarAppearance = {
      animal: p.gender === 'ANIMAL',
      skin: skinNumber(p.skin),
      items: p.itemCodes.map((code) => ({ code })),
    };
    const isNew = !this.actors.has(p.aid);
    const actor = this.putActor(p.aid, p.name, appearance, p);
    if (isNew) actor.dir = (p.dir & 3) as Dir4;
    if (p.pet) this.pets.set(p.aid, p.pet);
    else this.pets.delete(p.aid);
    this.setPet(p.aid, p.pet?.code ?? null, (p.pet?.rideState ?? 0) !== 0);
  }

  removePlayer(aid: string, force = false): void {
    if (aid === this.localAid && !force) return;
    this.floats.delete(aid);
    this.actors.delete(aid);
    this.pets.delete(aid);
  }

  moveRemotePlayer(aid: string, px: number, py: number): void {
    this.moveActor(aid, { px, py });
  }

  petOf(aid: string): SquarePetInfo | undefined {
    return this.pets.get(aid);
  }

  updatePetRide(aid: string, petId: number, rideState: number): void {
    const pet = this.pets.get(aid);
    if (pet?.id !== petId) return;
    this.pets.set(aid, { ...pet, rideState });
    this.setPet(aid, pet.code, rideState !== 0);
  }

  protected override onSegment(from: IsoActor, to: WorldPoint, dir: Dir4): void {
    this.cb.onWalk(from.px, from.py, to.px, to.py, dir);
  }

  protected override onActorTap(actor: IsoActor): void {
    this.cb.onActorTap(actor);
  }

  protected override nameStyle(actor: IsoActor): { fill: string } {
    if (actor.isLocal) return { fill: '#fff36b' };
    if (actor.aid === this.whisperPartner) return { fill: '#ff9ec4' };
    return { fill: this.highFive.has(actor.aid) ? '#ffc94d' : '#ffffff' };
  }

  protected fallbackTile(tx: number, ty: number): string | null {
    return (tx + ty) % 2 ? '#dfe7f1' : '#eaf0f7';
  }

  protected drawBackdrop(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#8fd6f5';
    ctx.fillRect(0, 0, this.width, this.height);
  }
}
