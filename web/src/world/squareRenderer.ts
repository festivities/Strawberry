import type { AvatarAppearance } from '../avatar/avatarRenderer';
import { skinNumber } from '../avatar/colors';
import type { SquarePetInfo, SquarePlayer } from '../net/squareWs';
import { IsoView, type IsoActor } from './isoView';
import type { Dir4, WorldPoint } from './iso';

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
}

export class SquareRenderer extends IsoView {
  private readonly cb: SquareRendererCallbacks;
  private readonly pets = new Map<string, SquarePetInfo>();
  private highFive = new Set<string>();
  private whisperPartner = '';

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
