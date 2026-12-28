import type { AvatarAppearance } from '../avatar/avatarRenderer';
import {
  NPC_FISH_SPOT,
  NPC_FOOTPRINTS,
  NPC_HOUSE,
  NPC_MAILBOX,
  NPC_WARP_STONE,
  type FootprintPadState,
  type GardenNpc,
} from '../net/gardenWs';
import { EffectSet } from '../avatar/effects';
import { animationUrl } from '../net/versions';
import { IsoView, WORLD_FONT, type IsoActor, type PlacedObject } from './isoView';
import { GARDEN_GRID_N, gardenPxToTile, gardenTileToPx } from './iso';

export type GardenNpcKind = 'house' | 'mailbox' | 'warp' | 'footprints' | 'essence' | 'ore' | 'fish' | 'decor';

export interface GardenNpcLabel {
  kind: GardenNpcKind;
  title: string;
  /** Original icon shown on the spot's button. */
  icon?: string;
  /** Button colour behind a white icon. */
  fill?: string;
  badge?: string;
  actionType?: number;
}

export function classifyGardenNpc(npc: GardenNpc, isOwner: boolean, fp: FootprintPadState): GardenNpcLabel {
  switch (npc.npcIndex) {
    case NPC_HOUSE:
      return { kind: 'house', title: 'My Room', icon: '/ui_assets/UIImage_hd/myroom_ic_myroom.png' };
    case NPC_MAILBOX:
      return { kind: 'mailbox', title: 'Mailbox', icon: '/ui_assets/UIImage_hd/home_380_icon_mail.png' };
    case NPC_WARP_STONE:
      return { kind: 'warp', title: 'Warp Stone', icon: '/ui_assets/UIImage_hd/home_380_playsub_btn_square.png', fill: '#00b0cc' };
    case NPC_FOOTPRINTS:
      return {
        kind: 'footprints',
        title: 'Footprints',
        icon: '/garden01/quest_symbol/004_foot_print.png',
        badge: isOwner ? (fp.newCount > 0 ? String(fp.newCount) : undefined) : fp.viewIcon ? '!' : undefined,
      };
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

const icons = new Map<string, HTMLImageElement>();

function icon(url: string): HTMLImageElement | null {
  let img = icons.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    icons.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export class GardenRenderer extends IsoView {
  private readonly cb: GardenRendererCallbacks;
  private isOwner = true;
  private footprintPad: FootprintPadState = { viewIcon: false, newCount: 0, resetUnix: 0 };
  private npcs: NpcObject[] = [];
  private buttons: GardenButton[] = [];
  private readonly buttonArt = new Map<string, EffectSet>();
  private npcBoxes = new Map<GardenNpc, { x: number; y: number; w: number; h: number }>();

  constructor(canvas: HTMLCanvasElement, cb: GardenRendererCallbacks) {
    super(canvas);
    this.cb = cb;
    this.mapSize = GARDEN_GRID_N;
  }

  setContext(isOwner: boolean, mapStem: string, npcs: GardenNpc[], fp: FootprintPadState): void {
    this.isOwner = isOwner;
    this.footprintPad = fp;
    this.npcs = npcs.map((npc) => {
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
    this.buttons.forEach((b, i) => {
      const [file, symbol] = b.icon.includes('/') ? b.icon.split('/') : ['icon_effect', b.icon];
      let art = this.buttonArt.get(file);
      if (!art) this.buttonArt.set(file, (art = new EffectSet(this.cache, () => this.cdnHost, `${file}.aniproj`, `${file}/`)));
      const x = this.width - 44;
      const y = 190 + i * 84;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(0.5, 0.5);
      art.draw(ctx, symbol, now);
      ctx.restore();
      this.addHitBox(x - 38, y - 38, 76, 76, () => this.cb.onButton(b));
    });
  }

  setFootprintPad(fp: FootprintPadState): void {
    this.footprintPad = fp;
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
    this.npcBoxes.clear();
  }

  protected override onObjectDrawn(o: PlacedObject, x: number, y: number, w: number, h: number): void {
    const { npc } = o as NpcObject;
    if (npc) this.npcBoxes.set(npc, { x, y, w, h });
  }

  /** Icon buttons over the spots a player can use, in the original's white rounded style. */
  protected override drawOverlay(ctx: CanvasRenderingContext2D, now: number): void {
    this.drawButtons(ctx, now);
    const near = this.actors.get(this.localAid);
    for (const { npc } of this.npcs) {
      const label = classifyGardenNpc(npc, this.isOwner, this.footprintPad);
      const box = this.npcBoxes.get(npc);
      if (!label.title || !box || (label.kind === 'fish' && npc.serial !== 103)) continue;
      const act = () => this.approach(npc, () => this.cb.onNpcTap(npc, label));
      const size = near && Math.hypot(near.px - npc.px, near.py - npc.py) < 320 ? 44 : 34;
      const cx = box.x + box.w / 2;
      const top = Math.max(box.y - size - 4, box.y + box.h / 2 - 150) + Math.sin(now / 260 + npc.serial) * 2;
      ctx.save();
      ctx.shadowColor = 'rgba(40, 60, 80, 0.35)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = label.fill ?? '#ffffff';
      ctx.beginPath();
      ctx.roundRect(cx - size / 2, top, size, size, size * 0.32);
      ctx.fill();
      ctx.restore();
      const img = label.icon ? icon(label.icon) : null;
      if (img && label.fill) {
        const w = img.naturalWidth; // this texture keeps its lower half free for a caption
        ctx.drawImage(img, w * 0.2, w * 0.1, w * 0.6, w * 0.6, cx - size * 0.38, top + size * 0.12, size * 0.76, size * 0.76);
      } else if (img) {
        const fit = (size * 0.68) / Math.max(img.naturalWidth, img.naturalHeight);
        const w = img.naturalWidth * fit;
        const h = img.naturalHeight * fit;
        ctx.drawImage(img, cx - w / 2, top + (size - h) / 2, w, h);
      } else {
        ctx.fillStyle = '#4a4a6a';
        ctx.font = `700 10px ${WORLD_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.title, cx, top + size / 2, size - 4);
      }
      if (label.badge) {
        ctx.fillStyle = '#ff3b1f';
        ctx.beginPath();
        ctx.arc(cx + size / 2 - 3, top + 3, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 10px ${WORLD_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.badge, cx + size / 2 - 3, top + 3.5);
      }
      this.addHitBox(cx - size / 2, top, size, size, act);
    }
  }
}
