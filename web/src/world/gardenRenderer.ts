import type { AvatarAppearance } from '../avatar/avatarRenderer';
import {
  NPC_FISH_SPOT,
  NPC_FOOTPRINTS,
  NPC_HOUSE,
  NPC_MAILBOX,
  NPC_WARP_STONE,
  type GardenNpc,
} from '../net/gardenWs';
import { EffectSet } from '../avatar/effects';
import { animationUrl } from '../net/versions';
import { IsoView, type IsoActor, type PlacedObject } from './isoView';
import type { MapPackObject } from './mworldpack';
import { GARDEN_GRID_N, gardenPxToTile, gardenTileToPx } from './iso';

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
      return { kind: 'music', title: 'Music' };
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
}

export interface GardenRendererCallbacks {
  onButton: (button: GardenButton) => void;
  onNpcTap: (npc: GardenNpc, label: GardenNpcLabel) => void;
  onActorTap: (actor: IsoActor) => void;
}

interface NpcObject extends PlacedObject {
  npc: GardenNpc;
}

export class GardenRenderer extends IsoView {
  private readonly cb: GardenRendererCallbacks;
  private isOwner = true;
  private npcs: NpcObject[] = [];
  /** Fishing spots by the number of the map object they belong to; they are no objects of their own. */
  private fishSpots = new Map<number, GardenNpc>();
  private buttons: GardenButton[] = [];
  private readonly buttonArt = new Map<string, EffectSet>();

  constructor(canvas: HTMLCanvasElement, cb: GardenRendererCallbacks) {
    super(canvas);
    this.cb = cb;
    this.mapSize = GARDEN_GRID_N;
  }

  setContext(isOwner: boolean, mapStem: string, npcs: GardenNpc[]): void {
    this.isOwner = isOwner;
    const fish = (npc: GardenNpc) => classifyGardenNpc(npc).kind === 'fish';
    this.fishSpots = new Map(npcs.filter(fish).map((npc) => [npc.hostIdx, npc]));
    this.npcs = npcs.filter((npc) => !fish(npc)).map((npc) => {
      const t = gardenPxToTile(npc.px, npc.py);
      return { npc, code: npc.hostCode, tx: Math.round(t.tx), ty: Math.round(t.ty), dir: npc.dir };
    });
    if (mapStem) void this.loadMap('garden', mapStem);
  }

  setButtons(buttons: GardenButton[]): void {
    this.buttons = buttons;
  }

  /** The right-hand event column of the own Garden (`NaGardenEventManager::ShowEventAniButton` 0x1f862ec). */
  private drawButtons(ctx: CanvasRenderingContext2D, now: number): void {
    if (!this.isOwner) return;
    const pt = Math.max(1.15, Math.min(this.width / 320, this.height / 480, 1.6)); // as `--pt` in the stylesheet
    this.buttons.forEach((b, i) => {
      const [file, symbol] = b.icon.includes('/') ? b.icon.split('/') : ['icon_effect', b.icon];
      let art = this.buttonArt.get(file);
      if (!art) this.buttonArt.set(file, (art = new EffectSet(this.cache, () => this.cdnHost, `${file}.aniproj`, `${file}/`)));
      const x = this.width - 34 * pt;
      const y = 130 + (48 + i * 58) * pt; // `L_BTN_POS_01` to `05` stand 58 points apart
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(pt / 2, pt / 2);
      art.draw(ctx, symbol, now);
      ctx.restore();
      this.addHitBox(x - 28 * pt, y - 28 * pt, 56 * pt, 56 * pt, () => this.cb.onButton(b));
    });
  }

  setLocalActor(aid: string, name: string, appearance: AvatarAppearance, tx: number, ty: number): void {
    this.localAid = aid;
    this.focus(this.putActor(aid, name, appearance, gardenTileToPx(tx, ty), true));
  }

  syncRemoteActors(
    remotes: Array<{ aid: string; name: string; appearance: AvatarAppearance; px: number; py: number }>,
  ): void {
    const keep = new Set([this.localAid, ...remotes.map((r) => r.aid)]);
    for (const aid of [...this.actors.keys()]) if (!keep.has(aid)) this.actors.delete(aid);
    for (const r of remotes) if (r.aid !== this.localAid) this.putActor(r.aid, r.name, r.appearance, r);
  }

  removeActor(aid: string): void {
    if (aid !== this.localAid) this.actors.delete(aid);
  }

  moveRemoteActor(aid: string, px: number, py: number): void {
    this.moveActor(aid, { px, py });
  }

  /** Walks next to a spot, then runs its action. */
  approach(npc: GardenNpc, done: () => void): void {
    this.walkTo({ px: npc.px, py: npc.py - 40 }, done);
  }

  protected override objects(): Iterable<PlacedObject> {
    return this.npcs;
  }

  protected override isSolid(o: PlacedObject): boolean {
    return (o as NpcObject).npc.npcIndex !== NPC_FOOTPRINTS; // the pad is stepped on
  }

  protected override onActorTap(actor: IsoActor): void {
    this.cb.onActorTap(actor);
  }

  protected fallbackTile(tx: number, ty: number): string | null {
    if (tx < 8 || tx > 52 || ty < 8 || ty > 52) return null;
    return (tx + ty) % 2 ? '#94d558' : '#a0df64';
  }

  protected drawBackdrop(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#92d8e6'; // the standard sky wall's own colour
    ctx.fillRect(0, 0, this.width, this.height);
  }

  protected override drawOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    this.drawButtons(ctx, now);
  }

  protected override objectTap(o: PlacedObject): (() => void) | undefined {
    const spot = this.fishSpots.get((o as MapPackObject).idx);
    const npc = (o as NpcObject).npc ?? (spot?.hostCode === o.code ? spot : undefined);
    return npc && classifyGardenNpc(npc).kind !== 'decor' ? () => this.use(npc) : undefined;
  }

  /** Walks to a part of the Garden and does what it is there for. */
  use(npc: GardenNpc): void {
    const label = classifyGardenNpc(npc);
    const o = this.npcs.find((n) => n.npc.serial === npc.serial);
    if (label.kind === 'bench' && o) this.sitOn(o);
    else this.approach(npc, () => this.cb.onNpcTap(npc, label));
  }
}
