import { AvatarEngine, type AvatarAppearance } from '../avatar/avatarRenderer';
import { itemAssetBasePath } from '../avatar/itemcode';
import { AssetCache } from '../net/cache';
import {
  NPC_FISH_SPOT,
  NPC_FOOTPRINTS,
  NPC_HOUSE,
  NPC_MAILBOX,
  NPC_WARP_STONE,
  type FootprintPadState,
  type GardenNpc,
} from '../net/gardenWs';
import { resolveAssetUrl } from '../net/urls';
import {
  TILE_HALF_H,
  TILE_HALF_W,
  findTilePath,
  gardenPxToTile,
  gardenTileToPx,
  type TileCoord,
} from './iso';
import { parseWorldPack, type ParsedWorldPack } from './mworldpack';

export interface GardenActorEntity {
  aid: string;
  name: string;
  isLocal: boolean;
  px: number;
  py: number;
  facingRight: boolean;
  appearance: AvatarAppearance;
  path: TileCoord[];
  targetPx: number | null;
  targetPy: number | null;
  emoteText: string | null;
  emoteUntil: number;
  onArrive?: () => void;
}

export interface GardenNpcLabel {
  kind: 'house' | 'mailbox' | 'warp' | 'footprints' | 'essence' | 'ore' | 'fish' | 'decor';
  title: string;
  badge?: string;
  color: string;
  actionType?: number;
}

export function classifyGardenNpc(npc: GardenNpc, isOwner: boolean, fp: FootprintPadState): GardenNpcLabel {
  if (npc.npcIndex === NPC_HOUSE) {
    return { kind: 'house', title: isOwner ? 'My Room' : 'Room', color: '#ff6d8d' };
  }
  if (npc.npcIndex === NPC_MAILBOX) {
    return { kind: 'mailbox', title: 'Mailbox', color: '#3bb5e8' };
  }
  if (npc.npcIndex === NPC_WARP_STONE) {
    return { kind: 'warp', title: 'Square', color: '#f3a712' };
  }
  if (npc.npcIndex === NPC_FOOTPRINTS) {
    return {
      kind: 'footprints',
      title: isOwner ? 'Footprints' : 'Stamp',
      badge: isOwner && fp.newCount > 0 ? String(fp.newCount) : !isOwner && fp.viewIcon ? '!' : undefined,
      color: '#ff5b7a',
    };
  }
  if (npc.npcIndex === NPC_FISH_SPOT || npc.serial === 103 || npc.serial >= 120) {
    return { kind: 'fish', title: 'Fish', color: '#24b5d3', actionType: 40 };
  }
  if (npc.serial === 101 || npc.hostCode.startsWith('GUET') || npc.hostCode.startsWith('GUES')) {
    return { kind: 'essence', title: 'Essence', color: '#50bc16', actionType: 41 };
  }
  if (npc.serial === 102 || npc.hostCode.startsWith('GUOR')) {
    return { kind: 'ore', title: 'Ore', color: '#8f69f0', actionType: 42 };
  }
  return { kind: 'decor', title: '', color: '#9aa4ae' };
}

const EMOTE_LABELS: Record<number, string> = {
  13: 'Wave!',
  54: 'Happy!',
  105: 'Sparkle!',
};

export interface GardenRendererCallbacks {
  onNpcTap: (npc: GardenNpc, label: GardenNpcLabel) => void;
  onActorTap: (actor: GardenActorEntity) => void;
}

interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  npc?: GardenNpc;
  label?: GardenNpcLabel;
  actor?: GardenActorEntity;
}

/**
 * 60 FPS clean-room isometric Garden renderer matching Cherry's exact N=60 gardenPx geometry
 * (`px = 40*(60+tx-ty)`, `py = 20*(119-tx-ty)`), with real `.mworldpack` loading + sunny LINE PLAY
 * fallback terrain, shared 1:1 `.avb` AvatarRenderer for all players, and touch/mouse controls.
 */
export class GardenRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cb: GardenRendererCallbacks;
  private readonly cache = new AssetCache();
  private readonly avatarRenderer = new AvatarEngine();

  private cdnHost = '';
  private rafId = 0;
  private lastTime = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;

  // Camera centered in world pixels (Cocos2d Y-up)
  private camX = 2040;
  private camY = 1000;
  private zoom = 0.92;
  private userPanned = false;

  private isOwner = true;
  private footprintPad: FootprintPadState = { viewIcon: false, newCount: 0, resetUnix: 0 };
  private npcs: GardenNpc[] = [];
  private actors = new Map<string, GardenActorEntity>();
  private localAid = '';

  // Optional loaded .mworldpack floor tile + prop sprites
  private worldPack: ParsedWorldPack | null = null;
  private floorTileImg: HTMLImageElement | null = null;
  private spriteImages = new Map<string, HTMLImageElement | null>();
  private spritePromises = new Map<string, Promise<void>>();
  private loadedStem = '';

  // Tap target ripple
  private ripple: { px: number; py: number; startedAt: number } | null = null;
  private hitBoxes: HitBox[] = [];

  // Pointer gesture tracking (pan, pinch, tap)
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; camX: number; camY: number; moved: boolean } | null =
    null;
  private pinchStart: { dist: number; zoom: number } | null = null;

  constructor(canvas: HTMLCanvasElement, cb: GardenRendererCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2D unavailable');
    this.ctx = ctx;
    this.cb = cb;

    this.resize = this.resize.bind(this);
    this.loop = this.loop.bind(this);
    window.addEventListener('resize', this.resize);
    this.installPointerControls();
    this.resize();
    this.rafId = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resize);
  }

  setCdnHost(cdnHost: string): void {
    this.cdnHost = cdnHost;
    this.avatarRenderer.setCdnHost(cdnHost);
  }

  setContext(isOwner: boolean, mapStem: string, npcs: GardenNpc[], fp: FootprintPadState): void {
    this.isOwner = isOwner;
    this.npcs = npcs;
    this.footprintPad = fp;
    for (const n of npcs) {
      if (n.hostCode) void this.preloadPropSprite(n.hostCode);
    }
    if (mapStem && mapStem !== this.loadedStem) {
      this.loadedStem = mapStem;
      void this.loadWorldPack(mapStem);
    }
  }

  setFootprintPad(fp: FootprintPadState): void {
    this.footprintPad = fp;
  }

  setLocalActor(
    aid: string,
    name: string,
    appearance: AvatarAppearance,
    tx: number,
    ty: number,
  ): void {
    this.localAid = aid;
    const { px, py } = gardenTileToPx(tx, ty);
    const existing = this.actors.get(aid);
    if (existing) {
      existing.name = name;
      existing.appearance = appearance;
      existing.px = px;
      existing.py = py;
      existing.path = [];
      existing.targetPx = null;
      existing.targetPy = null;
      existing.onArrive = undefined;
    } else {
      this.actors.set(aid, {
        aid,
        name,
        isLocal: true,
        px,
        py,
        facingRight: false,
        appearance,
        path: [],
        targetPx: null,
        targetPy: null,
        emoteText: null,
        emoteUntil: 0,
      });
    }
    this.avatarRenderer.setAppearance(appearance);
    this.camX = px;
    this.camY = py + 40;
    this.userPanned = false;
  }

  syncRemoteActors(
    remotes: Array<{
      aid: string;
      name: string;
      appearance: AvatarAppearance;
      px: number;
      py: number;
    }>,
  ): void {
    const keep = new Set<string>([this.localAid]);
    for (const r of remotes) {
      if (r.aid === this.localAid) continue;
      keep.add(r.aid);
      const existing = this.actors.get(r.aid);
      if (existing) {
        existing.name = r.name;
        existing.appearance = r.appearance;
      } else {
        this.actors.set(r.aid, {
          aid: r.aid,
          name: r.name,
          isLocal: false,
          px: r.px,
          py: r.py,
          facingRight: false,
          appearance: r.appearance,
          path: [],
          targetPx: null,
          targetPy: null,
          emoteText: null,
          emoteUntil: 0,
        });
      }
    }
    for (const aid of [...this.actors.keys()]) {
      if (!keep.has(aid)) {
        this.actors.delete(aid);
      }
    }
  }

  removeActor(aid: string): void {
    if (aid === this.localAid) return;
    this.actors.delete(aid);
  }

  moveRemoteActor(aid: string, curX: number, curY: number, tgtX: number, tgtY: number): void {
    const actor = this.actors.get(aid);
    if (!actor || actor.isLocal) return;
    if (Math.hypot(actor.px - curX, actor.py - curY) > 220) {
      actor.px = curX;
      actor.py = curY;
    }
    actor.targetPx = tgtX;
    actor.targetPy = tgtY;
    if (Math.abs(tgtX - actor.px) > 1) {
      actor.facingRight = tgtX > actor.px;
    }
  }

  playRemoteAction(aid: string, actionType: number): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    actor.emoteText = EMOTE_LABELS[actionType] ?? '♪';
    actor.emoteUntil = performance.now() + 3000;
  }

  walkLocalToPx(px: number, py: number, onArrive?: () => void): void {
    const local = this.actors.get(this.localAid);
    if (!local) {
      onArrive?.();
      return;
    }
    const startTile = gardenPxToTile(local.px, local.py);
    const goalTile = gardenPxToTile(px, py);
    const path = findTilePath(startTile, goalTile, new Set(), {
      minX: 2,
      maxX: 57,
      minY: 2,
      maxY: 57,
    });
    local.path = path;
    local.onArrive = onArrive;
    this.userPanned = false;
    this.ripple = { px, py, startedAt: performance.now() };
    if (path.length === 0) {
      local.onArrive = undefined;
      onArrive?.();
    }
  }

  recenter(): void {
    const local = this.actors.get(this.localAid);
    if (!local) return;
    this.camX = local.px;
    this.camY = local.py + 40;
    this.userPanned = false;
  }

  private async loadWorldPack(stem: string): Promise<void> {
    this.worldPack = null;
    this.floorTileImg = null;
    try {
      const url = resolveAssetUrl(`/garden/${encodeURIComponent(stem)}.mworldpack`, this.cdnHost);
      const buf = await this.cache.fetchBuffer(url);
      if (this.loadedStem !== stem) return;
      const parsed = await parseWorldPack(buf);
      if (this.loadedStem !== stem) return;
      this.worldPack = parsed;
      if (parsed.tileNames.length > 0) {
        const pngBytes = parsed.tiles.get(parsed.tileNames[0]);
        if (pngBytes) {
          this.floorTileImg = await this.decodePng(pngBytes);
        }
      }
      for (const obj of parsed.objects.slice(0, 40)) {
        void this.preloadPropSprite(obj.code);
      }
    } catch {
      // Graceful fallback to stylized sunny LINE PLAY isometric garden when pack isn't cached in lab.
    }
  }

  private async preloadPropSprite(code: string): Promise<void> {
    if (!code || this.spriteImages.has(code) || this.spritePromises.has(code)) return;
    const base = itemAssetBasePath(code);
    if (!base) {
      this.spriteImages.set(code, null);
      return;
    }
    const task = (async () => {
      for (const file of ['fl_l0_a00.png', 'fr_l0_a00.png', 'dp.png']) {
        try {
          const url = resolveAssetUrl(`${base}/${file}`, this.cdnHost);
          const buf = await this.cache.fetchBuffer(url);
          const img = await this.decodePng(new Uint8Array(buf));
          this.spriteImages.set(code, img);
          return;
        } catch {
          // Try next filename
        }
      }
      this.spriteImages.set(code, null);
    })();
    this.spritePromises.set(code, task);
    await task;
    this.spritePromises.delete(code);
  }

  private async decodePng(bytes: Uint8Array): Promise<HTMLImageElement> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'image/png' });
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('png decode failed'));
        img.src = objUrl;
      });
      return img;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width || window.innerWidth);
    this.height = Math.max(1, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    // Slightly closer zoom on narrow portrait phones so avatars and bubbles read clearly
    if (this.width < 600 && this.zoom > 0.85) {
      this.zoom = 0.78;
    }
  }

  private worldToScreen(px: number, py: number): { x: number; y: number } {
    return {
      x: (px - this.camX) * this.zoom + this.width * 0.5,
      y: (this.camY - py) * this.zoom + this.height * 0.52,
    };
  }

  private screenToWorld(sx: number, sy: number): { px: number; py: number } {
    return {
      px: (sx - this.width * 0.5) / this.zoom + this.camX,
      py: this.camY - (sy - this.height * 0.52) / this.zoom,
    };
  }

  private installPointerControls(): void {
    this.canvas.style.touchAction = 'none';

    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.activePointers.set(e.pointerId, { x, y });

      if (this.activePointers.size === 1) {
        this.dragStart = { x, y, camX: this.camX, camY: this.camY, moved: false };
        this.pinchStart = null;
      } else if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        this.pinchStart = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          zoom: this.zoom,
        };
        this.dragStart = null;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.activePointers.set(e.pointerId, { x, y });

      if (this.activePointers.size === 2 && this.pinchStart && this.pinchStart.dist > 10) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.zoom = Math.max(0.45, Math.min(1.85, this.pinchStart.zoom * (dist / this.pinchStart.dist)));
        return;
      }

      if (this.dragStart) {
        const dx = x - this.dragStart.x;
        const dy = y - this.dragStart.y;
        if (Math.hypot(dx, dy) > 8) {
          this.dragStart.moved = true;
          this.userPanned = true;
          this.camX = this.dragStart.camX - dx / this.zoom;
          this.camY = this.dragStart.camY + dy / this.zoom;
        }
      }
    });

    const endPointer = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const wasTap = this.dragStart && !this.dragStart.moved && this.activePointers.size === 1;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.pinchStart = null;
      if (this.activePointers.size === 0) this.dragStart = null;
      if (wasTap) {
        this.handleTap(x, y);
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        this.zoom = Math.max(0.45, Math.min(1.85, this.zoom * factor));
      },
      { passive: false },
    );
  }

  private handleTap(sx: number, sy: number): void {
    // Check interactive bubbles / props / remote avatars top-down
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const hb = this.hitBoxes[i];
      if (sx >= hb.x && sx <= hb.x + hb.w && sy >= hb.y && sy <= hb.y + hb.h) {
        if (hb.npc && hb.label) {
          const npc = hb.npc;
          const label = hb.label;
          this.walkLocalToPx(npc.px, npc.py - 32, () => {
            this.cb.onNpcTap(npc, label);
          });
          return;
        }
        if (hb.actor && !hb.actor.isLocal) {
          this.cb.onActorTap(hb.actor);
          return;
        }
      }
    }

    // Otherwise walk to tapped ground tile
    const w = this.screenToWorld(sx, sy);
    this.walkLocalToPx(w.px, w.py);
  }

  private stepActors(dt: number, now: number): void {
    const walkSpeed = 275; // world px/sec
    for (const actor of this.actors.values()) {
      if (actor.emoteUntil > 0 && now > actor.emoteUntil) {
        actor.emoteText = null;
        actor.emoteUntil = 0;
      }

      if (actor.isLocal) {
        if (actor.path.length > 0) {
          const next = gardenTileToPx(actor.path[0].tx, actor.path[0].ty);
          const dx = next.px - actor.px;
          const dy = next.py - actor.py;
          const dist = Math.hypot(dx, dy);
          if (Math.abs(dx) > 1) actor.facingRight = dx > 0;
          const step = walkSpeed * dt;
          if (dist <= step) {
            actor.px = next.px;
            actor.py = next.py;
            actor.path.shift();
            if (actor.path.length === 0 && actor.onArrive) {
              const fn = actor.onArrive;
              actor.onArrive = undefined;
              fn();
            }
          } else {
            actor.px += (dx / dist) * step;
            actor.py += (dy / dist) * step;
          }
          actor.appearance = {
            ...actor.appearance,
            animation: 'walk',
            facingRight: actor.facingRight,
          };
        } else {
          actor.appearance = {
            ...actor.appearance,
            animation: 'idle',
            facingRight: actor.facingRight,
          };
        }
        if (!this.userPanned) {
          const follow = Math.min(1, dt * 6);
          this.camX += (actor.px - this.camX) * follow;
          this.camY += (actor.py + 40 - this.camY) * follow;
        }
      } else if (actor.targetPx !== null && actor.targetPy !== null) {
        const dx = actor.targetPx - actor.px;
        const dy = actor.targetPy - actor.py;
        const dist = Math.hypot(dx, dy);
        if (Math.abs(dx) > 1) actor.facingRight = dx > 0;
        const step = walkSpeed * 0.72 * dt;
        if (dist <= step) {
          actor.px = actor.targetPx;
          actor.py = actor.targetPy;
          actor.targetPx = null;
          actor.targetPy = null;
          actor.appearance = { ...actor.appearance, animation: 'idle', facingRight: actor.facingRight };
        } else {
          actor.px += (dx / dist) * step;
          actor.py += (dy / dist) * step;
          actor.appearance = { ...actor.appearance, animation: 'walk', facingRight: actor.facingRight };
        }
      } else {
        actor.appearance = { ...actor.appearance, animation: 'idle', facingRight: actor.facingRight };
      }
    }
  }

  private drawIsoDiamond(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    hw: number,
    hh: number,
    fill: string,
    stroke?: string,
  ): void {
    ctx.beginPath();
    ctx.moveTo(sx, sy - hh);
    ctx.lineTo(sx + hw, sy);
    ctx.lineTo(sx, sy + hh);
    ctx.lineTo(sx - hw, sy);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private drawTerrain(ctx: CanvasRenderingContext2D): void {
    // Sunny LINE PLAY sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, this.height);
    skyGrad.addColorStop(0, '#72d4f8');
    skyGrad.addColorStop(0.45, '#b6ebff');
    skyGrad.addColorStop(1, '#daf5c4');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Visible Garden courtyard tile range (N=60; active lawn around 8..52 × 8..52)
    const minT = 8;
    const maxT = 52;
    const minY = 8;
    const maxY = 52;
    const hw = TILE_HALF_W * this.zoom;
    const hh = TILE_HALF_H * this.zoom;

    // Ground base diamond under the whole garden
    const top = this.worldToScreen(gardenTileToPx(minT, minY).px, gardenTileToPx(minT, minY).py);
    const right = this.worldToScreen(gardenTileToPx(maxT, minY).px, gardenTileToPx(maxT, minY).py);
    const bottom = this.worldToScreen(gardenTileToPx(maxT, maxY).px, gardenTileToPx(maxT, maxY).py);
    const left = this.worldToScreen(gardenTileToPx(minT, maxY).px, gardenTileToPx(minT, maxY).py);

    ctx.beginPath();
    ctx.moveTo(top.x, top.y - hh);
    ctx.lineTo(right.x + hw, right.y);
    ctx.lineTo(bottom.x, bottom.y + hh);
    ctx.lineTo(left.x - hw, left.y);
    ctx.closePath();
    ctx.fillStyle = '#97d95c';
    ctx.fill();
    ctx.strokeStyle = '#6fb838';
    ctx.lineWidth = Math.max(2, 4 * this.zoom);
    ctx.stroke();

    // Render individual isometric tiles only inside the visible viewport
    for (let tx = minT; tx <= maxT; tx++) {
      for (let ty = minY; ty <= maxY; ty++) {
        const w = gardenTileToPx(tx, ty);
        const s = this.worldToScreen(w.px, w.py);
        if (s.x + hw < -40 || s.x - hw > this.width + 40 || s.y + hh < -40 || s.y - hh > this.height + 40) {
          continue;
        }
        if (this.floorTileImg) {
          ctx.drawImage(this.floorTileImg, s.x - hw, s.y - hh, hw * 2, hh * 2);
          continue;
        }
        // Subtle sunlit meadow checkerboard + warm stone footpath connecting owner & visitor spawns
        const isPath =
          (Math.abs(tx - 32) <= 1 && ty >= 34 && ty <= 41) ||
          (Math.abs(ty - 38) <= 1 && tx >= 28 && tx <= 37);
        const alt = (tx + ty) % 2 === 0;
        const fill = isPath
          ? alt
            ? '#f5ebd6'
            : '#ede0c4'
          : alt
            ? '#a0df64'
            : '#94d558';
        this.drawIsoDiamond(ctx, s.x, s.y, hw + 0.4, hh + 0.4, fill);

        // Occasional tiny daisies on grass tiles (deterministic hash)
        const h = ((tx * 73856093) ^ (ty * 19349663)) & 31;
        if (!isPath && h === 3 && this.zoom >= 0.6) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(s.x, s.y, Math.max(1.8, 3.2 * this.zoom), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffd43b';
          ctx.beginPath();
          ctx.arc(s.x, s.y, Math.max(1, 1.5 * this.zoom), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // White picket fence along the back-left & back-right borders
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, 3 * this.zoom);
    ctx.beginPath();
    ctx.moveTo(left.x - hw * 0.5, left.y - 12 * this.zoom);
    ctx.lineTo(top.x, top.y - hh - 12 * this.zoom);
    ctx.lineTo(right.x + hw * 0.5, right.y - 12 * this.zoom);
    ctx.stroke();
  }

  private drawStylizedNpc(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    label: GardenNpcLabel,
    npc: GardenNpc,
    now: number,
  ): void {
    const z = this.zoom;
    const sprite = npc.hostCode ? this.spriteImages.get(npc.hostCode) : null;
    if (sprite && sprite.naturalWidth > 0) {
      const sw = sprite.naturalWidth * 0.65 * z;
      const sh = sprite.naturalHeight * 0.65 * z;
      ctx.drawImage(sprite, sx - sw / 2, sy - sh + 16 * z, sw, sh);
    } else {
      // Clean stylized isometric LINE PLAY landmarks when item PNGs aren't cached
      ctx.save();
      ctx.translate(sx, sy);
      if (label.kind === 'house') {
        // Pastel cottage
        ctx.fillStyle = '#fff5ea';
        ctx.strokeStyle = '#d2b49c';
        ctx.lineWidth = 2;
        ctx.fillRect(-38 * z, -56 * z, 76 * z, 52 * z);
        ctx.strokeRect(-38 * z, -56 * z, 76 * z, 52 * z);
        ctx.fillStyle = '#ff6f8c';
        ctx.beginPath();
        ctx.moveTo(-48 * z, -54 * z);
        ctx.lineTo(0, -96 * z);
        ctx.lineTo(48 * z, -54 * z);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#8b5e3c';
        ctx.fillRect(-11 * z, -30 * z, 22 * z, 26 * z);
      } else if (label.kind === 'fish') {
        // Shimmering fishing pond
        ctx.fillStyle = '#4ad1ee';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, 52 * z, 26 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (label.kind === 'essence') {
        // Glowing garden essence tree
        ctx.fillStyle = '#9c6b45';
        ctx.fillRect(-7 * z, -34 * z, 14 * z, 34 * z);
        ctx.fillStyle = '#5ed134';
        ctx.beginPath();
        ctx.arc(0, -48 * z, 28 * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff176';
        ctx.beginPath();
        ctx.arc(-9 * z, -52 * z, 5 * z, 0, Math.PI * 2);
        ctx.arc(10 * z, -44 * z, 4 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (label.kind === 'ore') {
        // Crystal ore cluster
        ctx.fillStyle = '#9b7ef7';
        ctx.beginPath();
        ctx.moveTo(-20 * z, 0);
        ctx.lineTo(-8 * z, -36 * z);
        ctx.lineTo(6 * z, -12 * z);
        ctx.lineTo(14 * z, -42 * z);
        ctx.lineTo(24 * z, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#efe9ff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (label.kind === 'warp') {
        // Golden Warp Stone
        ctx.fillStyle = '#ffd147';
        ctx.strokeStyle = '#d48d00';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -56 * z);
        ctx.lineTo(18 * z, -24 * z);
        ctx.lineTo(12 * z, 0);
        ctx.lineTo(-12 * z, 0);
        ctx.lineTo(-18 * z, -24 * z);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (label.kind === 'footprints') {
        // Footprint pad stone
        ctx.fillStyle = '#fff5f7';
        ctx.strokeStyle = '#ff6b8b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 26 * z, 14 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ff6b8b';
        ctx.font = `700 ${Math.round(14 * z)}px 'Noto Sans Variable', sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🐾', 0, 0);
      } else if (label.kind === 'mailbox') {
        ctx.fillStyle = '#8b5e3c';
        ctx.fillRect(-3 * z, -28 * z, 6 * z, 28 * z);
        ctx.fillStyle = '#3bb5e8';
        ctx.fillRect(-14 * z, -40 * z, 28 * z, 16 * z);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.arc(0, -10 * z, 10 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (!label.title) return;
    // Secondary moreFish spots share the pond visually without crowding 18 duplicate "Fish" bubbles.
    if (label.kind === 'fish' && npc.serial !== 103) return;

    // Floating interactive LINE PLAY pill bubble
    const bob = Math.sin(now * 0.004 + npc.serial) * 3;
    const bx = sx;
    const by = sy - (label.kind === 'house' ? 104 : 62) * z + bob;
    const fontSize = Math.max(11, Math.round(12 * Math.min(1.15, z + 0.15)));
    ctx.font = `700 ${fontSize}px 'Noto Sans Variable', sans-serif`;
    const textW = ctx.measureText(label.title).width;
    const pw = textW + 22;
    const ph = 24;

    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = label.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx - pw / 2, by - ph / 2, pw, ph, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = label.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.title, bx, by + 0.5);

    if (label.badge) {
      ctx.fillStyle = '#ff4e6f';
      ctx.beginPath();
      ctx.arc(bx + pw / 2 - 2, by - ph / 2 + 2, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 10px 'Noto Sans Variable', sans-serif`;
      ctx.fillText(label.badge, bx + pw / 2 - 2, by - ph / 2 + 2.5);
    }
    ctx.restore();

    // Register generous hit box covering both prop & floating bubble
    this.hitBoxes.push({
      x: sx - Math.max(pw / 2, 34 * z),
      y: by - ph / 2 - 6,
      w: Math.max(pw, 68 * z),
      h: sy - (by - ph / 2) + 28 * z,
      npc,
      label,
    });
  }

  private drawActor(ctx: CanvasRenderingContext2D, actor: GardenActorEntity, now: number): void {
    const s = this.worldToScreen(actor.px, actor.py);
    const scale = 0.42 * this.zoom;

    this.avatarRenderer.setAppearance(actor.appearance);
    const drew = this.avatarRenderer.draw(ctx, now, s.x, s.y, scale);
    if (!drew) {
      // Fallback placeholder silhouette while .avb body rig loads
      ctx.save();
      ctx.fillStyle = '#ffd7bd';
      ctx.beginPath();
      ctx.arc(s.x, s.y - 46 * this.zoom, 18 * this.zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Name pill beneath avatar
    const fontSize = Math.max(11, Math.round(11.5 * Math.min(1.15, this.zoom + 0.15)));
    ctx.font = `700 ${fontSize}px 'Noto Sans Variable', sans-serif`;
    const tw = ctx.measureText(actor.name).width;
    const pw = tw + 16;
    const ph = 20;
    const ny = s.y + 14 * this.zoom;

    ctx.save();
    ctx.fillStyle = actor.isLocal ? 'rgba(79, 184, 13, 0.92)' : 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = actor.isLocal ? '#ffffff' : '#e0d8cf';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(s.x - pw / 2, ny - ph / 2, pw, ph, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = actor.isLocal ? '#ffffff' : '#3c3430';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(actor.name, s.x, ny + 0.5);

    if (actor.emoteText) {
      const ey = s.y - 108 * this.zoom;
      const ew = ctx.measureText(actor.emoteText).width + 18;
      ctx.fillStyle = '#fff9db';
      ctx.strokeStyle = '#f5a600';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(s.x - ew / 2, ey - 12, ew, 24, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#8b5700';
      ctx.fillText(actor.emoteText, s.x, ey + 0.5);
    }
    ctx.restore();

    if (!actor.isLocal) {
      this.hitBoxes.push({
        x: s.x - 32 * this.zoom,
        y: s.y - 105 * this.zoom,
        w: 64 * this.zoom,
        h: 120 * this.zoom,
        actor,
      });
    }
  }

  private loop(now: number): void {
    const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0.016;
    this.lastTime = now;
    this.stepActors(dt, now);

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    this.drawTerrain(ctx);

    // Draw walk destination ripple if active
    if (this.ripple) {
      const age = (now - this.ripple.startedAt) / 650;
      if (age >= 1) {
        this.ripple = null;
      } else {
        const rs = this.worldToScreen(this.ripple.px, this.ripple.py);
        ctx.save();
        ctx.strokeStyle = `rgba(79, 184, 13, ${1 - age})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(
          rs.x,
          rs.y,
          (12 + age * 26) * this.zoom,
          (6 + age * 13) * this.zoom,
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        ctx.restore();
      }
    }

    // Painter's depth-sorted render list: descending py (back-to-front in Cocos2d Y-up)
    type DrawItem = { py: number; draw: () => void };
    const items: DrawItem[] = [];
    this.hitBoxes = [];

    if (this.worldPack) {
      for (const obj of this.worldPack.objects) {
        const sprite = this.spriteImages.get(obj.code);
        if (!sprite || sprite.naturalWidth === 0) continue;
        const w = gardenTileToPx(obj.tx, obj.ty);
        items.push({
          py: w.py,
          draw: () => {
            const s = this.worldToScreen(w.px, w.py);
            const sw = sprite.naturalWidth * 0.65 * this.zoom;
            const sh = sprite.naturalHeight * 0.65 * this.zoom;
            ctx.drawImage(sprite, s.x - sw / 2, s.y - sh + 16 * this.zoom, sw, sh);
          },
        });
      }
    }

    for (const npc of this.npcs) {
      const label = classifyGardenNpc(npc, this.isOwner, this.footprintPad);
      items.push({
        py: npc.py,
        draw: () => {
          const s = this.worldToScreen(npc.px, npc.py);
          this.drawStylizedNpc(ctx, s.x, s.y, label, npc, now);
        },
      });
    }

    for (const actor of this.actors.values()) {
      items.push({
        py: actor.py,
        draw: () => this.drawActor(ctx, actor, now),
      });
    }

    items.sort((a, b) => b.py - a.py);
    for (const it of items) {
      it.draw();
    }

    ctx.restore();
    this.rafId = requestAnimationFrame(this.loop);
  }
}
