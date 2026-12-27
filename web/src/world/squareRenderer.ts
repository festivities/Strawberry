import { AvatarEngine, type AvatarAppearance } from '../avatar/avatarRenderer';
import { itemAssetBasePath } from '../avatar/itemcode';
import { AssetCache } from '../net/cache';
import type { SquarePetInfo, SquarePlayer } from '../net/squareWs';
import { resolveAssetUrl } from '../net/urls';
import {
  TILE_HALF_H,
  TILE_HALF_W,
  findTilePath,
  squarePxToTile,
  squareTileToPx,
  type TileCoord,
} from './iso';
import { parseWorldPack, type ParsedWorldPack } from './mworldpack';

export interface SquareActorEntity {
  aid: string;
  name: string;
  isLocal: boolean;
  px: number;
  py: number;
  facingRight: boolean;
  appearance: AvatarAppearance;
  pet: SquarePetInfo | null;
  whisperStep: number;
  path: TileCoord[];
  targetPx: number | null;
  targetPy: number | null;
  chatText: string | null;
  chatUntil: number;
  chatIsWhisper: boolean;
  emoteText: string | null;
  emoteUntil: number;
}

export interface SquareThemePalette {
  skyTop: string;
  skyBottom: string;
  tileA: string;
  tileB: string;
  plazaA: string;
  plazaB: string;
  border: string;
  accent: string;
}

const DEFAULT_MAP_SIZES: Record<number, number> = {
  1: 160,
  3: 160,
  4: 180,
  5: 160,
  6: 160,
  8: 160,
  10: 220,
  12: 120,
  13: 160,
  15: 160,
  16: 180,
  17: 140,
  18: 180,
  19: 140,
  20: 140,
  23: 140,
  24: 140,
  25: 180,
  26: 140,
  27: 140,
};

export function themeMapSize(themeId: number): number {
  return DEFAULT_MAP_SIZES[themeId] ?? 160;
}

export function themePalette(themeId: number): SquareThemePalette {
  switch (themeId) {
    case 6: // Treasure Island — tropical beach & turquoise water
      return {
        skyTop: '#64d3f5',
        skyBottom: '#b9f3fc',
        tileA: '#f5e1a8',
        tileB: '#edd492',
        plazaA: '#fae9bc',
        plazaB: '#f1dca4',
        border: '#44c2e3',
        accent: '#ff8a3d',
      };
    case 3: // LINE Café — warm cream & patio wood
      return {
        skyTop: '#ffdfb8',
        skyBottom: '#fff3e2',
        tileA: '#f2e4d0',
        tileB: '#e8d6bc',
        plazaA: '#fff5e6',
        plazaB: '#f4e3cc',
        border: '#cfa57a',
        accent: '#d96f4e',
      };
    case 16: // LINE Park — lush sunny park
    case 5: // Pet Theme Park
    case 18: // LINE Stadium
      return {
        skyTop: '#7fd4ff',
        skyBottom: '#d9f4ff',
        tileA: '#a7e272',
        tileB: '#9bd965',
        plazaA: '#f5f1e3',
        plazaB: '#ebe5d3',
        border: '#72be47',
        accent: '#39b54a',
      };
    case 23: // Frozen 2 Square
    case 24: // Under the Sea
      return {
        skyTop: '#75c4f8',
        skyBottom: '#d4f3ff',
        tileA: '#d9f2ff',
        tileB: '#c8e8fa',
        plazaA: '#eef9ff',
        plazaB: '#dcf2ff',
        border: '#63b3ed',
        accent: '#3594e6',
      };
    case 15: // Sanrio
    case 17: // Hatsune Miku
    case 27: // Disney Disco
    case 19: // Dance Hall
    case 20: // Secret Square
      return {
        skyTop: '#ffd1ea',
        skyBottom: '#eef5ff',
        tileA: '#fce9f4',
        tileB: '#f5dceb',
        plazaA: '#fff6fb',
        plazaB: '#f9e6f2',
        border: '#f09ec7',
        accent: '#ff5d9e',
      };
    default: // LINE City / Shibuya / Plaza
      return {
        skyTop: '#87d3ff',
        skyBottom: '#e3f6ff',
        tileA: '#e8eef5',
        tileB: '#dde5ee',
        plazaA: '#f9fbfe',
        plazaB: '#eef3f9',
        border: '#9cb5cc',
        accent: '#00b900',
      };
  }
}

const SQUARE_EMOTE_LABELS: Record<number, string> = {
  13: '👋 Wave!',
  54: '😊 Happy!',
  105: '✨ Sparkle!',
};

export interface SquareRendererCallbacks {
  onActorTap: (actor: SquareActorEntity) => void;
  onWalkGoal: (curPx: number, curPy: number, targetPx: number, targetPy: number, dir: number) => void;
}

interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  actor: SquareActorEntity;
}

/**
 * 60 FPS clean-room isometric 20-player Square renderer.
 * Supports variable map sizes (N=120..220), real `/world/<mapFile>.mworldpack` terrain + sprites,
 * vibrant themed LINE PLAY plaza fallback, shared `.avb` skeletal avatars + follow/ride pets,
 * speech/whisper bubbles, high-five sparkle badges, and mobile-first touch pan/pinch/tap controls.
 */
export class SquareRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cb: SquareRendererCallbacks;
  private readonly cache = new AssetCache();
  private readonly avatarEngine = new AvatarEngine();

  private cdnHost = '';
  private themeId = 1;
  private mapSize = 160;
  private rafId = 0;
  private lastTime = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;

  private camX = 6920;
  private camY = 2920;
  private zoom = 0.9;
  private userPanned = false;

  private localAid = '';
  private spawnTile: TileCoord = { tx: 93, ty: 80 };
  private actors = new Map<string, SquareActorEntity>();
  private highFiveTargets = new Set<string>();
  private whisperPartnerAid = '';

  private worldPack: ParsedWorldPack | null = null;
  private floorTileImg: HTMLImageElement | null = null;
  private spriteImages = new Map<string, HTMLImageElement | null>();
  private spritePromises = new Map<string, Promise<void>>();
  private loadedStem = '';

  private ripple: { px: number; py: number; startedAt: number } | null = null;
  private hitBoxes: HitBox[] = [];

  // Pointer/gesture tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; camX: number; camY: number; moved: boolean } | null = null;
  private pinchStartDist = 0;
  private pinchStartZoom = 0.9;

  private readonly onResizeBound: () => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onWheelBound: (e: WheelEvent) => void;

  constructor(canvas: HTMLCanvasElement, cb: SquareRendererCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.cb = cb;

    this.onResizeBound = () => this.resize();
    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerMoveBound = (e) => this.handlePointerMove(e);
    this.onPointerUpBound = (e) => this.handlePointerUp(e);
    this.onWheelBound = (e) => this.handleWheel(e);

    window.addEventListener('resize', this.onResizeBound);
    this.canvas.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
    this.canvas.addEventListener('wheel', this.onWheelBound, { passive: false });

    this.resize();
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResizeBound);
    this.canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    this.canvas.removeEventListener('wheel', this.onWheelBound);
  }

  setCdnHost(host: string): void {
    this.cdnHost = host;
    this.avatarEngine.setCdnHost(host);
  }

  setLocalAid(aid: string): void {
    this.localAid = aid;
  }

  setHighFiveTargets(targets: Iterable<string>): void {
    this.highFiveTargets = new Set(targets);
  }

  setWhisperPartner(aid: string): void {
    this.whisperPartnerAid = aid;
  }

  loadSquareMap(themeId: number, mapFile: string): void {
    this.themeId = themeId;
    this.mapSize = themeMapSize(themeId);
    const stem = mapFile.replace(/\.mworldpack$/i, '');
    if (!stem || stem === this.loadedStem) return;
    this.loadedStem = stem;
    this.worldPack = null;
    this.floorTileImg = null;
    void this.fetchWorldPack(stem);
  }

  setRoster(players: SquarePlayer[]): void {
    const next = new Map<string, SquareActorEntity>();
    for (const p of players) {
      const existing = this.actors.get(p.aid);
      const actor = this.buildActor(p, existing);
      next.set(p.aid, actor);
    }
    this.actors = next;
    const local = this.actors.get(this.localAid);
    if (local) {
      this.spawnTile = squarePxToTile(local.px, local.py, this.mapSize);
      this.camX = local.px;
      this.camY = local.py;
      this.userPanned = false;
    }
  }

  upsertPlayer(p: SquarePlayer): void {
    const existing = this.actors.get(p.aid);
    this.actors.set(p.aid, this.buildActor(p, existing));
  }

  removePlayer(aid: string): void {
    if (aid === this.localAid) return;
    this.actors.delete(aid);
  }

  moveRemotePlayer(aid: string, _curX: number, _curY: number, targetX: number, targetY: number, dir: number): void {
    const actor = this.actors.get(aid);
    if (!actor || actor.isLocal) return;
    actor.targetPx = targetX;
    actor.targetPy = targetY;
    actor.path = [];
    if (targetX !== actor.px) {
      actor.facingRight = targetX > actor.px;
    } else if (dir === 1 || dir === 3) {
      actor.facingRight = true;
    }
  }

  showChatBubble(aid: string, msg: string, isWhisper = false): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    actor.chatText = msg;
    actor.chatIsWhisper = isWhisper;
    actor.chatUntil = performance.now() + 6500;
  }

  showEmote(aid: string, actionTypeOrText: number | string): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    actor.emoteText =
      typeof actionTypeOrText === 'string'
        ? actionTypeOrText
        : SQUARE_EMOTE_LABELS[actionTypeOrText] ?? '✨';
    actor.emoteUntil = performance.now() + 3200;
  }

  updatePetRide(aid: string, petId: number, rideState: number): void {
    const actor = this.actors.get(aid);
    if (!actor || !actor.pet) return;
    if (actor.pet.id === petId) {
      actor.pet = { ...actor.pet, rideState };
    }
  }

  updateWhisperStep(aid: string, step: number): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    actor.whisperStep = step;
  }

  centerOnLocal(): void {
    const local = this.actors.get(this.localAid);
    if (!local) return;
    this.camX = local.px;
    this.camY = local.py;
    this.userPanned = false;
  }

  getActor(aid: string): SquareActorEntity | undefined {
    return this.actors.get(aid);
  }

  private buildActor(p: SquarePlayer, existing?: SquareActorEntity): SquareActorEntity {
    const appearance: AvatarAppearance = {
      animal: p.gender === 'ANIMAL',
      skin: Number.parseInt(p.skin || '1', 10) || 1,
      items: p.itemCodes.map((code) => ({ code })),
    };
    return {
      aid: p.aid,
      name: p.name,
      isLocal: p.aid === this.localAid,
      px: existing ? existing.px : p.px,
      py: existing ? existing.py : p.py,
      facingRight: existing ? existing.facingRight : true,
      appearance,
      pet: p.pet,
      whisperStep: p.whisperStep,
      path: existing ? existing.path : [],
      targetPx: existing ? existing.targetPx : null,
      targetPy: existing ? existing.targetPy : null,
      chatText: existing ? existing.chatText : null,
      chatUntil: existing ? existing.chatUntil : 0,
      chatIsWhisper: existing ? existing.chatIsWhisper : false,
      emoteText: existing ? existing.emoteText : null,
      emoteUntil: existing ? existing.emoteUntil : 0,
    };
  }

  private async fetchWorldPack(stem: string): Promise<void> {
    try {
      const url = resolveAssetUrl(`/world/${encodeURIComponent(stem)}.mworldpack`, this.cdnHost);
      const buf = await this.cache.fetchBuffer(url);
      if (this.loadedStem !== stem) return;
      const pack = await parseWorldPack(buf);
      if (this.loadedStem !== stem) return;
      this.worldPack = pack;
      const firstTileName = pack.tileNames[0];
      const firstTileBytes = firstTileName ? pack.tiles.get(firstTileName) : undefined;
      if (firstTileBytes && firstTileBytes.length > 8) {
        const blob = new Blob([new Uint8Array(firstTileBytes)], { type: 'image/png' });
        const blobUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(blobUrl);
          if (this.loadedStem === stem) this.floorTileImg = img;
        };
        img.onerror = () => URL.revokeObjectURL(blobUrl);
        img.src = blobUrl;
      }
    } catch {
      // Fallback themed plaza terrain remains active cleanly
    }
  }

  private ensurePropSprite(code: string): HTMLImageElement | null {
    if (!code) return null;
    if (this.spriteImages.has(code)) return this.spriteImages.get(code) ?? null;
    if (!this.spritePromises.has(code)) {
      const p = (async () => {
        const base = itemAssetBasePath(code);
        const url = resolveAssetUrl(`${base}/${code}.png`, this.cdnHost);
        try {
          const img = await new Promise<HTMLImageElement | null>((resolve) => {
            const el = new Image();
            el.crossOrigin = 'anonymous';
            el.onload = () => resolve(el);
            el.onerror = () => resolve(null);
            el.src = url;
          });
          this.spriteImages.set(code, img);
        } catch {
          this.spriteImages.set(code, null);
        }
      })();
      this.spritePromises.set(code, p);
    }
    return null;
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width || window.innerWidth));
    this.height = Math.max(1, Math.round(rect.height || window.innerHeight));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.width <= 640 && this.zoom > 0.86) {
      this.zoom = 0.78;
    }
  }

  private worldToScreen(px: number, py: number): { sx: number; sy: number } {
    return {
      sx: this.width * 0.5 + (px - this.camX) * this.zoom,
      sy: this.height * 0.54 - (py - this.camY) * this.zoom,
    };
  }

  private screenToWorld(sx: number, sy: number): { px: number; py: number } {
    return {
      px: this.camX + (sx - this.width * 0.5) / this.zoom,
      py: this.camY - (sy - this.height * 0.54) / this.zoom,
    };
  }

  private handlePointerDown(e: PointerEvent): void {
    this.canvas.setPointerCapture?.(e.pointerId);
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.activePointers.set(e.pointerId, { x, y });

    if (this.activePointers.size === 1) {
      this.dragStart = { x, y, camX: this.camX, camY: this.camY, moved: false };
    } else if (this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()];
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.pinchStartZoom = this.zoom;
      this.dragStart = null;
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.activePointers.has(e.pointerId)) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.activePointers.set(e.pointerId, { x, y });

    if (this.activePointers.size === 2 && this.pinchStartDist > 10) {
      const pts = [...this.activePointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.zoom = Math.max(0.42, Math.min(1.85, this.pinchStartZoom * (dist / this.pinchStartDist)));
      return;
    }

    if (this.dragStart && this.activePointers.size === 1) {
      const dx = x - this.dragStart.x;
      const dy = y - this.dragStart.y;
      if (Math.hypot(dx, dy) > 8) {
        this.dragStart.moved = true;
        this.userPanned = true;
      }
      if (this.dragStart.moved) {
        this.camX = this.dragStart.camX - dx / this.zoom;
        this.camY = this.dragStart.camY + dy / this.zoom;
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const wasTap = this.dragStart !== null && !this.dragStart.moved && this.activePointers.size === 1;
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) {
      this.dragStart = null;
    }
    if (wasTap) {
      this.handleTap(x, y);
    }
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    this.zoom = Math.max(0.42, Math.min(1.85, this.zoom * factor));
  }

  private handleTap(sx: number, sy: number): void {
    // Check remote player hitboxes front-to-back first
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const hb = this.hitBoxes[i];
      if (sx >= hb.x && sx <= hb.x + hb.w && sy >= hb.y && sy <= hb.y + hb.h) {
        if (!hb.actor.isLocal) {
          this.cb.onActorTap(hb.actor);
          return;
        }
      }
    }

    // Walk local player to tapped ground tile
    const local = this.actors.get(this.localAid);
    if (!local) return;
    const world = this.screenToWorld(sx, sy);
    const goal = squarePxToTile(world.px, world.py, this.mapSize);
    const cur = squarePxToTile(local.px, local.py, this.mapSize);

    // Clamp walk destination within a generous walkable plaza window around spawn/current tile
    const minX = Math.max(4, Math.min(Math.round(cur.tx), Math.round(this.spawnTile.tx)) - 26);
    const maxX = Math.min(this.mapSize - 5, Math.max(Math.round(cur.tx), Math.round(this.spawnTile.tx)) + 26);
    const minY = Math.max(4, Math.min(Math.round(cur.ty), Math.round(this.spawnTile.ty)) - 26);
    const maxY = Math.min(this.mapSize - 5, Math.max(Math.round(cur.ty), Math.round(this.spawnTile.ty)) + 26);

    const blocked = new Set<number>();
    const path = findTilePath(cur, goal, blocked, { minX, maxX, minY, maxY }, 700);
    if (path.length === 0) return;

    const finalTile = path[path.length - 1];
    const destPx = squareTileToPx(finalTile.tx, finalTile.ty, this.mapSize);
    const dir = destPx.px >= local.px ? 1 : 0;
    local.path = path;
    local.targetPx = null;
    local.targetPy = null;
    this.ripple = { px: destPx.px, py: destPx.py, startedAt: performance.now() };
    this.userPanned = false;
    this.cb.onWalkGoal(local.px, local.py, destPx.px, destPx.py, dir);
  }

  private loop(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.update(dt, now);
    this.draw(now);
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private update(dt: number, now: number): void {
    const speed = 195; // smooth LINE PLAY walking speed in world px/sec
    for (const actor of this.actors.values()) {
      if (actor.chatText && now > actor.chatUntil) actor.chatText = null;
      if (actor.emoteText && now > actor.emoteUntil) actor.emoteText = null;

      if (actor.path.length > 0) {
        const next = squareTileToPx(actor.path[0].tx, actor.path[0].ty, this.mapSize);
        const dx = next.px - actor.px;
        const dy = next.py - actor.py;
        const dist = Math.hypot(dx, dy);
        if (Math.abs(dx) > 1) actor.facingRight = dx > 0;
        const step = speed * dt;
        if (dist <= step) {
          actor.px = next.px;
          actor.py = next.py;
          actor.path.shift();
        } else {
          actor.px += (dx / dist) * step;
          actor.py += (dy / dist) * step;
        }
      } else if (actor.targetPx !== null && actor.targetPy !== null) {
        const dx = actor.targetPx - actor.px;
        const dy = actor.targetPy - actor.py;
        const dist = Math.hypot(dx, dy);
        if (Math.abs(dx) > 1) actor.facingRight = dx > 0;
        const step = speed * dt;
        if (dist <= step) {
          actor.px = actor.targetPx;
          actor.py = actor.targetPy;
          actor.targetPx = null;
          actor.targetPy = null;
        } else {
          actor.px += (dx / dist) * step;
          actor.py += (dy / dist) * step;
        }
      }
    }

    if (!this.userPanned) {
      const local = this.actors.get(this.localAid);
      if (local) {
        const lerp = Math.min(1, dt * 6);
        this.camX += (local.px - this.camX) * lerp;
        this.camY += (local.py - this.camY) * lerp;
      }
    }
  }

  private draw(now: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const pal = themePalette(this.themeId);
    const sky = ctx.createLinearGradient(0, 0, 0, this.height);
    sky.addColorStop(0, pal.skyTop);
    sky.addColorStop(1, pal.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.width, this.height);

    this.drawGround(ctx, pal);
    this.drawRipple(ctx, now, pal);
    this.drawSceneEntities(ctx, now, pal);

    ctx.restore();
  }

  private drawGround(ctx: CanvasRenderingContext2D, pal: SquareThemePalette): void {
    // Only draw visible tile window around current camera for smooth 60 FPS even on N=220 maps
    const center = squarePxToTile(this.camX, this.camY, this.mapSize);
    const radius = Math.min(34, Math.ceil(Math.max(this.width, this.height) / (TILE_HALF_H * 2 * this.zoom)) + 6);
    const minTx = Math.max(0, Math.floor(center.tx - radius));
    const maxTx = Math.min(this.mapSize - 1, Math.ceil(center.tx + radius));
    const minTy = Math.max(0, Math.floor(center.ty - radius));
    const maxTy = Math.min(this.mapSize - 1, Math.ceil(center.ty + radius));

    const spTx = Math.round(this.spawnTile.tx);
    const spTy = Math.round(this.spawnTile.ty);
    const hw = TILE_HALF_W * this.zoom;
    const hh = TILE_HALF_H * this.zoom;

    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        const wp = squareTileToPx(tx, ty, this.mapSize);
        const { sx, sy } = this.worldToScreen(wp.px, wp.py);
        if (sx < -hw * 2 || sx > this.width + hw * 2 || sy < -hh * 2 || sy > this.height + hh * 2) {
          continue;
        }

        if (this.floorTileImg) {
          ctx.drawImage(this.floorTileImg, sx - hw, sy - hh, hw * 2, hh * 2);
          continue;
        }

        const distPlaza = Math.hypot(tx - spTx, ty - spTy);
        const even = (tx + ty) % 2 === 0;
        const isPlaza = distPlaza < 9.5;
        const isPath = Math.abs(tx - spTx) <= 1 || Math.abs(ty - spTy) <= 1;

        ctx.beginPath();
        ctx.moveTo(sx, sy - hh);
        ctx.lineTo(sx + hw, sy);
        ctx.lineTo(sx, sy + hh);
        ctx.lineTo(sx - hw, sy);
        ctx.closePath();

        if (isPlaza || isPath) {
          ctx.fillStyle = even ? pal.plazaA : pal.plazaB;
        } else {
          ctx.fillStyle = even ? pal.tileA : pal.tileB;
        }
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Subtle central plaza emblem medallion at spawn when using fallback terrain
    if (!this.floorTileImg) {
      const centerWp = squareTileToPx(spTx, spTy, this.mapSize);
      const { sx, sy } = this.worldToScreen(centerWp.px, centerWp.py);
      ctx.save();
      ctx.strokeStyle = pal.border;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(1.5, 2.5 * this.zoom);
      ctx.beginPath();
      ctx.ellipse(sx, sy, 140 * this.zoom, 70 * this.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawRipple(ctx: CanvasRenderingContext2D, now: number, pal: SquareThemePalette): void {
    if (!this.ripple) return;
    const elapsed = (now - this.ripple.startedAt) / 650;
    if (elapsed >= 1) {
      this.ripple = null;
      return;
    }
    const { sx, sy } = this.worldToScreen(this.ripple.px, this.ripple.py);
    const r = (10 + elapsed * 26) * this.zoom;
    ctx.save();
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha = 1 - elapsed;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(sx, sy, r, r * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawSceneEntities(ctx: CanvasRenderingContext2D, now: number, pal: SquareThemePalette): void {
    type DrawItem =
      | { kind: 'prop'; py: number; px: number; code: string }
      | { kind: 'actor'; py: number; actor: SquareActorEntity };

    const items: DrawItem[] = [];

    if (this.worldPack) {
      for (const prop of this.worldPack.objects) {
        if (!prop.code) continue;
        const wp = squareTileToPx(prop.tx, prop.ty, this.mapSize);
        const { sx, sy } = this.worldToScreen(wp.px, wp.py);
        if (sx < -160 || sx > this.width + 160 || sy < -160 || sy > this.height + 160) continue;
        items.push({ kind: 'prop', px: wp.px, py: wp.py, code: prop.code });
      }
    }

    for (const actor of this.actors.values()) {
      items.push({ kind: 'actor', py: actor.py, actor });
    }

    // Painter's order: larger Cocos2d Y (further back) draws first
    items.sort((a, b) => b.py - a.py);

    this.hitBoxes = [];
    for (const it of items) {
      if (it.kind === 'prop') {
        const img = this.ensurePropSprite(it.code);
        if (!img) continue;
        const { sx, sy } = this.worldToScreen(it.px, it.py);
        const w = img.naturalWidth * 0.55 * this.zoom;
        const h = img.naturalHeight * 0.55 * this.zoom;
        ctx.drawImage(img, sx - w * 0.5, sy - h + 14 * this.zoom, w, h);
        continue;
      }

      this.drawActor(ctx, it.actor, now, pal);
    }
  }

  private drawActor(
    ctx: CanvasRenderingContext2D,
    actor: SquareActorEntity,
    now: number,
    pal: SquareThemePalette,
  ): void {
    const { sx, sy } = this.worldToScreen(actor.px, actor.py);
    if (sx < -140 || sx > this.width + 140 || sy < -180 || sy > this.height + 180) return;

    const moving = actor.path.length > 0 || actor.targetPx !== null;
    const bob = moving ? Math.abs(Math.sin(now * 0.014)) * 6 * this.zoom : Math.sin(now * 0.0035 + Number(actor.aid || 1)) * 1.4 * this.zoom;

    // Ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(30, 48, 66, 0.2)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2 * this.zoom, 24 * this.zoom, 11 * this.zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Draw follow/ride pet companion if equipped
    if (actor.pet) {
      const petOffX = (actor.facingRight ? -42 : 42) * this.zoom;
      const petOffY = 6 * this.zoom - Math.abs(Math.sin(now * 0.006 + actor.pet.id)) * 3 * this.zoom;
      this.drawPetBadge(ctx, sx + petOffX, sy + petOffY, actor.pet);
    }

    // 1:1 .avb Avatar sprite (falls back to clean chibi silhouette while .avb rig loads)
    const scale = 0.52 * this.zoom;
    actor.appearance.facingRight = actor.facingRight;
    actor.appearance.animation = moving ? 'walk' : 'idle';
    this.avatarEngine.setAppearance(actor.appearance);
    const drew = this.avatarEngine.draw(ctx, now, sx, sy - bob, scale);
    if (!drew) {
      ctx.save();
      ctx.fillStyle = '#ffd7bd';
      ctx.beginPath();
      ctx.arc(sx, sy - bob - 46 * this.zoom, 18 * this.zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const avH = 128 * this.zoom;
    const avW = 68 * this.zoom;
    this.hitBoxes.push({
      x: sx - avW * 0.5,
      y: sy - avH,
      w: avW,
      h: avH + 14 * this.zoom,
      actor,
    });

    // High-Five golden sparkle badge on eligible remote targets
    const canHighFive = !actor.isLocal && this.highFiveTargets.has(actor.aid);
    const isWhisperPartner = !actor.isLocal && this.whisperPartnerAid === actor.aid;

    // Nameplate pill
    ctx.save();
    ctx.font = `700 ${Math.max(10, Math.round(12 * this.zoom))}px "Noto Sans", sans-serif`;
    const prefix = canHighFive ? '✋ ' : isWhisperPartner ? '💬 ' : '';
    const label = `${prefix}${actor.name}`;
    const textW = ctx.measureText(label).width;
    const padX = 8 * this.zoom;
    const pillW = textW + padX * 2;
    const pillH = Math.max(18, 20 * this.zoom);
    const pillX = sx - pillW * 0.5;
    const pillY = sy + 10 * this.zoom;

    ctx.fillStyle = actor.isLocal
      ? '#00b900'
      : isWhisperPartner
        ? '#f45b9a'
        : canHighFive
          ? '#ffb516'
          : 'rgba(255,255,255,0.94)';
    ctx.strokeStyle = actor.isLocal
      ? '#ffffff'
      : isWhisperPartner
        ? '#ffffff'
        : canHighFive
          ? '#fff6cc'
          : pal.border;
    ctx.lineWidth = 1.6;
    this.roundRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = actor.isLocal || isWhisperPartner || canHighFive ? '#ffffff' : '#263445';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, pillY + pillH * 0.52);
    ctx.restore();

    // Speech / Whisper bubble above head
    if (actor.chatText) {
      this.drawSpeechBubble(ctx, sx, sy - avH - 8 * this.zoom, actor.chatText, actor.chatIsWhisper);
    } else if (actor.emoteText) {
      this.drawSpeechBubble(ctx, sx, sy - avH - 8 * this.zoom, actor.emoteText, false, true);
    }
  }

  private drawPetBadge(ctx: CanvasRenderingContext2D, x: number, y: number, pet: SquarePetInfo): void {
    ctx.save();
    const r = 13 * this.zoom;
    ctx.fillStyle = pet.rideState ? '#ff98b6' : '#ffe99c';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y - r, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = `${Math.max(10, Math.round(13 * this.zoom))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pet.rideState ? '🦄' : '🐾', x, y - r);

    if (pet.name) {
      ctx.font = `600 ${Math.max(9, Math.round(10 * this.zoom))}px "Noto Sans", sans-serif`;
      ctx.fillStyle = '#33465a';
      ctx.fillText(pet.name, x, y + 6 * this.zoom);
    }
    ctx.restore();
  }

  private drawSpeechBubble(
    ctx: CanvasRenderingContext2D,
    cx: number,
    bottomY: number,
    text: string,
    isWhisper: boolean,
    isEmote = false,
  ): void {
    ctx.save();
    const fontSize = Math.max(11, Math.round(12.5 * this.zoom));
    ctx.font = `600 ${fontSize}px "Noto Sans", sans-serif`;
    const clipped = text.length > 42 ? `${text.slice(0, 41)}…` : text;
    const prefix = isWhisper ? '🔒 ' : '';
    const display = `${prefix}${clipped}`;
    const tw = ctx.measureText(display).width;
    const padX = 10;
    const w = Math.min(240, tw + padX * 2);
    const h = fontSize + 14;
    const x = cx - w * 0.5;
    const y = bottomY - h;

    ctx.fillStyle = isWhisper ? '#fff0f7' : isEmote ? '#fff9db' : 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = isWhisper ? '#f45b9a' : isEmote ? '#ffb516' : '#4fb7e6';
    ctx.lineWidth = 2;
    this.roundRect(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    // Pointer tail
    ctx.beginPath();
    ctx.moveTo(cx - 5, y + h - 1);
    ctx.lineTo(cx, y + h + 6);
    ctx.lineTo(cx + 5, y + h - 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isWhisper ? '#a4245d' : '#1f2e3d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(display, cx, y + h * 0.52, w - 12);
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
