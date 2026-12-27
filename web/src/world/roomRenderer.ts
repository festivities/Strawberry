import { AvatarEngine, type AvatarAppearance } from '../avatar/avatarRenderer';
import { itemAssetBasePath } from '../avatar/itemcode';
import { AssetCache } from '../net/cache';
import {
  allPlacedItems,
  type RoomDir,
  type RoomLayoutData,
  type RoomPlacedItem,
} from '../net/roomApi';
import {
  PARTY_SPAWN_TX,
  PARTY_SPAWN_TY,
  roomPxToTile,
  roomTileToPx,
  type PartyMoveState,
  type PartyPetInfo,
} from '../net/roomPartyWs';
import { resolveAssetUrl } from '../net/urls';
import { findTilePath, TILE_HALF_H, TILE_HALF_W, type TileCoord } from './iso';

export interface RoomActorEntity {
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
  chatText: string | null;
  chatUntil: number;
  emoteText: string | null;
  emoteUntil: number;
}

export interface RoomRendererCallbacks {
  onSelectPlaced: (item: RoomPlacedItem | null) => void;
  onMovePlaced: (seq: string, tx: number, ty: number) => void;
  onLocalWalk: (move: PartyMoveState) => void;
  onActorTap: (actor: RoomActorEntity) => void;
}

const ROOM_EMOTES: Record<number, string> = {
  13: 'Wave!',
  54: 'Happy!',
  105: 'Sparkle!',
};

interface FurnitureSpriteEntry {
  img: HTMLImageElement;
  flipX: boolean;
}

interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  placed?: RoomPlacedItem;
  actor?: RoomActorEntity;
}

/**
 * 60 FPS clean-room isometric My Room & Room Party renderer.
 * Matches Cherry's exact `partyTilePx` projection (`12×12`..`36×36`, `80×40` diamonds,
 * `px = 40*(tx-ty+N)`, `py = 20*(2N-1-tx-ty)`), supports multi-layer furniture
 * (`floorItem` / `wallItem` / `item`), facing sprites (`fr`/`fl`/`bl`/`br` + mirror fallback),
 * Room Edit grid selection/placement, and live multi-avatar Room Party walking + speech bubbles.
 */
export class RoomRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cb: RoomRendererCallbacks;
  private readonly cache = new AssetCache();
  private readonly avatarEngine = new AvatarEngine();

  private cdnHost = '';
  private rafId = 0;
  private lastTime = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;

  private layout: RoomLayoutData | null = null;
  private editMode = false;
  private selectedSeq: string | null = null;
  private localAid = '';

  private camX = 480;
  private camY = 260;
  private zoom = 1.0;

  private actors = new Map<string, RoomActorEntity>();
  private pets: PartyPetInfo[] = [];

  private floorImg: HTMLImageElement | null = null;
  private wallLImg: HTMLImageElement | null = null;
  private wallRImg: HTMLImageElement | null = null;
  private loadedFloorCd = '';
  private loadedWallCd = '';

  private furnSprites = new Map<string, FurnitureSpriteEntry | null>();
  private furnPromises = new Map<string, Promise<void>>();

  private ripple: { px: number; py: number; startedAt: number } | null = null;
  private hitBoxes: HitBox[] = [];

  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; camX: number; camY: number; moved: boolean } | null =
    null;
  private pinchStart: { dist: number; zoom: number } | null = null;

  constructor(canvas: HTMLCanvasElement, cb: RoomRendererCallbacks) {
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
    this.avatarEngine.setCdnHost(cdnHost);
  }

  setEditMode(editing: boolean, selectedSeq: string | null): void {
    this.editMode = editing;
    this.selectedSeq = selectedSeq;
  }

  setLayout(layout: RoomLayoutData, recenter = false): void {
    this.layout = layout;
    if (layout.floor.cd !== this.loadedFloorCd) {
      this.loadedFloorCd = layout.floor.cd;
      void this.loadFloorTexture(layout.floor.cd);
    }
    if (layout.wall.cd !== this.loadedWallCd) {
      this.loadedWallCd = layout.wall.cd;
      void this.loadWallTextures(layout.wall.cd);
    }
    for (const p of allPlacedItems(layout)) {
      void this.preloadFurnitureSprite(p.cd, p.direction);
    }
    if (recenter) {
      this.recenter();
    }
  }

  recenter(): void {
    const n = this.layout?.tileSize ?? 12;
    const center = roomTileToPx(n * 0.5, n * 0.5, n);
    this.camX = center.px;
    this.camY = center.py + 55;
    const fitW = (this.width * 0.88) / (n * TILE_HALF_W * 2 + 120);
    const fitH = (this.height * 0.72) / (n * TILE_HALF_H * 2 + 240);
    this.zoom = Math.max(0.55, Math.min(1.25, Math.min(fitW, fitH)));
  }

  setLocalActor(aid: string, name: string, appearance: AvatarAppearance, px?: number, py?: number): void {
    this.localAid = aid;
    const n = this.layout?.tileSize ?? 12;
    const def = roomTileToPx(PARTY_SPAWN_TX, PARTY_SPAWN_TY, n);
    const sx = px ?? def.px;
    const sy = py ?? def.py;
    const existing = this.actors.get(aid);
    if (existing) {
      existing.name = name;
      existing.appearance = appearance;
      if (px !== undefined && py !== undefined) {
        existing.px = px;
        existing.py = py;
        existing.path = [];
      }
    } else {
      this.actors.set(aid, {
        aid,
        name,
        isLocal: true,
        px: sx,
        py: sy,
        facingRight: false,
        appearance,
        path: [],
        targetPx: null,
        targetPy: null,
        chatText: null,
        chatUntil: 0,
        emoteText: null,
        emoteUntil: 0,
      });
    }
    this.avatarEngine.setAppearance(appearance);
  }

  syncPartyRoster(
    members: Array<{
      aid: string;
      name: string;
      appearance: AvatarAppearance;
      move: PartyMoveState;
    }>,
    pets: PartyPetInfo[],
  ): void {
    this.pets = pets;
    const keep = new Set<string>([this.localAid]);
    for (const m of members) {
      keep.add(m.aid);
      if (m.aid === this.localAid) {
        const local = this.actors.get(this.localAid);
        if (local) {
          local.px = m.move.curX;
          local.py = m.move.curY;
          local.path = [];
        }
        continue;
      }
      const existing = this.actors.get(m.aid);
      if (existing) {
        existing.name = m.name;
        existing.appearance = m.appearance;
      } else {
        this.actors.set(m.aid, {
          aid: m.aid,
          name: m.name,
          isLocal: false,
          px: m.move.curX,
          py: m.move.curY,
          facingRight: false,
          appearance: m.appearance,
          path: [],
          targetPx: null,
          targetPy: null,
          chatText: null,
          chatUntil: 0,
          emoteText: null,
          emoteUntil: 0,
        });
      }
    }
    for (const aid of [...this.actors.keys()]) {
      if (!keep.has(aid)) this.actors.delete(aid);
    }
  }

  upsertPartyMember(
    m: { aid: string; name: string; appearance: AvatarAppearance; move: PartyMoveState },
    extraPets: PartyPetInfo[],
  ): void {
    if (extraPets.length > 0) {
      const byId = new Map(this.pets.map((p) => [p.petId, p]));
      for (const p of extraPets) byId.set(p.petId, p);
      this.pets = [...byId.values()];
    }
    if (m.aid === this.localAid) return;
    const existing = this.actors.get(m.aid);
    if (existing) {
      existing.name = m.name;
      existing.appearance = m.appearance;
      existing.px = m.move.curX;
      existing.py = m.move.curY;
    } else {
      this.actors.set(m.aid, {
        aid: m.aid,
        name: m.name,
        isLocal: false,
        px: m.move.curX,
        py: m.move.curY,
        facingRight: false,
        appearance: m.appearance,
        path: [],
        targetPx: null,
        targetPy: null,
        chatText: null,
        chatUntil: 0,
        emoteText: null,
        emoteUntil: 0,
      });
    }
  }

  removePartyMember(aid: string): void {
    if (aid === this.localAid) return;
    this.actors.delete(aid);
  }

  clearRemoteMembers(): void {
    this.pets = [];
    for (const aid of [...this.actors.keys()]) {
      if (aid !== this.localAid) this.actors.delete(aid);
    }
  }

  moveRemoteMember(aid: string, move: PartyMoveState): void {
    const actor = this.actors.get(aid);
    if (!actor || actor.isLocal) return;
    if (Math.hypot(actor.px - move.curX, actor.py - move.curY) > 200) {
      actor.px = move.curX;
      actor.py = move.curY;
    }
    actor.targetPx = move.targetX;
    actor.targetPy = move.targetY;
    if (Math.abs(move.targetX - actor.px) > 1) {
      actor.facingRight = move.targetX > actor.px;
    }
  }

  showChatBubble(aid: string, text: string): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    actor.chatText = text;
    actor.chatUntil = performance.now() + 6500;
  }

  showActionEmote(aid: string, actionType: number, customText?: string): void {
    const actor = this.actors.get(aid);
    if (!actor) return;
    actor.emoteText = customText || ROOM_EMOTES[actionType] || '♪';
    actor.emoteUntil = performance.now() + 3000;
  }

  private async decodePng(buf: ArrayBuffer): Promise<HTMLImageElement> {
    const blob = new Blob([buf], { type: 'image/png' });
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

  private async loadFloorTexture(cd: string): Promise<void> {
    this.floorImg = null;
    const base = itemAssetBasePath(cd);
    if (!base) return;
    try {
      const buf = await this.cache.fetchBuffer(resolveAssetUrl(`${base}/tile_1.png`, this.cdnHost));
      if (this.loadedFloorCd === cd) {
        this.floorImg = await this.decodePng(buf);
      }
    } catch {
      // Fallback painted floor
    }
  }

  private async loadWallTextures(cd: string): Promise<void> {
    this.wallLImg = null;
    this.wallRImg = null;
    const base = itemAssetBasePath(cd);
    if (!base) return;
    const loadOne = async (file: string) => {
      try {
        const buf = await this.cache.fetchBuffer(resolveAssetUrl(`${base}/${file}`, this.cdnHost));
        return await this.decodePng(buf);
      } catch {
        return null;
      }
    };
    const [wl, wr] = await Promise.all([loadOne('wall_l_1.png'), loadOne('wall_r_1.png')]);
    if (this.loadedWallCd === cd) {
      this.wallLImg = wl;
      this.wallRImg = wr;
    }
  }

  private async preloadFurnitureSprite(cd: string, dir: RoomDir): Promise<void> {
    const key = `${cd}:${dir}`;
    if (this.furnSprites.has(key) || this.furnPromises.has(key)) return;
    const base = itemAssetBasePath(cd);
    if (!base) {
      this.furnSprites.set(key, null);
      return;
    }

    const d = dir.toLowerCase();
    // Exact facing first, then mirrored sibling facing (Cherry internal/thumbs/mirror.go), then dp.png.
    const candidates: Array<{ file: string; flipX: boolean }> = [
      { file: `${d}_l0_a00.png`, flipX: false },
    ];
    if (d === 'fl') candidates.push({ file: 'fr_l0_a00.png', flipX: true });
    if (d === 'fr') candidates.push({ file: 'fl_l0_a00.png', flipX: true });
    if (d === 'bl') candidates.push({ file: 'br_l0_a00.png', flipX: true });
    if (d === 'br') candidates.push({ file: 'bl_l0_a00.png', flipX: true });
    candidates.push({ file: 'dp.png', flipX: false });

    const task = (async () => {
      for (const c of candidates) {
        try {
          const buf = await this.cache.fetchBuffer(resolveAssetUrl(`${base}/${c.file}`, this.cdnHost));
          const img = await this.decodePng(buf);
          this.furnSprites.set(key, { img, flipX: c.flipX });
          return;
        } catch {
          // Try next facing
        }
      }
      this.furnSprites.set(key, null);
    })();
    this.furnPromises.set(key, task);
    await task;
    this.furnPromises.delete(key);
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width || window.innerWidth);
    this.height = Math.max(1, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.layout) this.recenter();
  }

  private worldToScreen(px: number, py: number): { x: number; y: number } {
    return {
      x: (px - this.camX) * this.zoom + this.width * 0.5,
      y: (this.camY - py) * this.zoom + this.height * 0.54,
    };
  }

  private screenToWorld(sx: number, sy: number): { px: number; py: number } {
    return {
      px: (sx - this.width * 0.5) / this.zoom + this.camX,
      py: this.camY - (sy - this.height * 0.54) / this.zoom,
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
        this.zoom = Math.max(0.45, Math.min(2.0, this.pinchStart.zoom * (dist / this.pinchStart.dist)));
        return;
      }
      if (this.dragStart) {
        const dx = x - this.dragStart.x;
        const dy = y - this.dragStart.y;
        if (Math.hypot(dx, dy) > 8) {
          this.dragStart.moved = true;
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
      if (wasTap) this.handleTap(x, y);
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        this.zoom = Math.max(0.45, Math.min(2.0, this.zoom * factor));
      },
      { passive: false },
    );
  }

  private handleTap(sx: number, sy: number): void {
    const layout = this.layout;
    if (!layout) return;
    const n = layout.tileSize;

    if (this.editMode) {
      // Check if user tapped a placed furniture item to select it
      for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
        const hb = this.hitBoxes[i];
        if (hb.placed && sx >= hb.x && sx <= hb.x + hb.w && sy >= hb.y && sy <= hb.y + hb.h) {
          this.selectedSeq = hb.placed.seq;
          this.cb.onSelectPlaced(hb.placed);
          return;
        }
      }
      // If an item is already selected, move it to the tapped grid tile!
      if (this.selectedSeq) {
        const w = this.screenToWorld(sx, sy);
        const tile = roomPxToTile(w.px, w.py, n);
        const tx = Math.max(0, Math.min(n - 1, Math.round(tile.tx)));
        const ty = Math.max(0, Math.min(n - 1, Math.round(tile.ty)));
        this.cb.onMovePlaced(this.selectedSeq, tx, ty);
        this.ripple = { ...roomTileToPx(tx, ty, n), startedAt: performance.now() };
      }
      return;
    }

    // Check remote guest tap
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const hb = this.hitBoxes[i];
      if (hb.actor && !hb.actor.isLocal && sx >= hb.x && sx <= hb.x + hb.w && sy >= hb.y && sy <= hb.y + hb.h) {
        this.cb.onActorTap(hb.actor);
        return;
      }
    }

    // Walk local avatar to tapped room tile
    const local = this.actors.get(this.localAid);
    if (!local) return;
    const w = this.screenToWorld(sx, sy);
    const goal = roomPxToTile(w.px, w.py, n);
    const gx = Math.max(0, Math.min(n - 1, Math.round(goal.tx)));
    const gy = Math.max(0, Math.min(n - 1, Math.round(goal.ty)));
    const start = roomPxToTile(local.px, local.py, n);
    const path = findTilePath(start, { tx: gx, ty: gy }, new Set(), {
      minX: 0,
      maxX: n - 1,
      minY: 0,
      maxY: n - 1,
    });
    local.path = path;
    const tgt = roomTileToPx(gx, gy, n);
    this.ripple = { px: tgt.px, py: tgt.py, startedAt: performance.now() };
    this.cb.onLocalWalk({
      curX: local.px,
      curY: local.py,
      targetX: tgt.px,
      targetY: tgt.py,
      dir: tgt.px >= local.px ? 1 : 0,
      action: 2,
    });
  }

  private stepActors(dt: number, now: number): void {
    const n = this.layout?.tileSize ?? 12;
    const speed = 220;
    for (const actor of this.actors.values()) {
      if (actor.chatUntil > 0 && now > actor.chatUntil) {
        actor.chatText = null;
        actor.chatUntil = 0;
      }
      if (actor.emoteUntil > 0 && now > actor.emoteUntil) {
        actor.emoteText = null;
        actor.emoteUntil = 0;
      }
      if (actor.isLocal) {
        if (actor.path.length > 0) {
          const next = roomTileToPx(actor.path[0].tx, actor.path[0].ty, n);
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
          actor.appearance = { ...actor.appearance, animation: 'walk', facingRight: actor.facingRight };
        } else {
          actor.appearance = { ...actor.appearance, animation: 'idle', facingRight: actor.facingRight };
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

  private drawRoomCube(ctx: CanvasRenderingContext2D, layout: RoomLayoutData): void {
    const n = layout.tileSize;
    const hw = TILE_HALF_W * this.zoom;
    const hh = TILE_HALF_H * this.zoom;
    const wallH = 195 * this.zoom;

    // Warm LINE PLAY interior backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, this.height);
    bgGrad.addColorStop(0, '#eef7ff');
    bgGrad.addColorStop(1, '#fff4ea');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Isometric floor corners: top=(0,0), right=(N-1,0), bottom=(N-1,N-1), left=(0,N-1)
    const pTop = this.worldToScreen(roomTileToPx(0, 0, n).px, roomTileToPx(0, 0, n).py + TILE_HALF_H);
    const pRight = this.worldToScreen(
      roomTileToPx(n - 1, 0, n).px + TILE_HALF_W,
      roomTileToPx(n - 1, 0, n).py,
    );
    const pLeft = this.worldToScreen(
      roomTileToPx(0, n - 1, n).px - TILE_HALF_W,
      roomTileToPx(0, n - 1, n).py,
    );

    // Left wall quad
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pLeft.x, pLeft.y);
    ctx.lineTo(pTop.x, pTop.y);
    ctx.lineTo(pTop.x, pTop.y - wallH);
    ctx.lineTo(pLeft.x, pLeft.y - wallH);
    ctx.closePath();
    ctx.fillStyle = '#ffeef2';
    ctx.fill();
    if (this.wallLImg && this.wallLImg.naturalWidth > 0) {
      ctx.clip();
      ctx.drawImage(this.wallLImg, pLeft.x, pTop.y - wallH, pTop.x - pLeft.x, pLeft.y - (pTop.y - wallH));
    } else {
      // Soft vertical pastel stripes matching LINE PLAY starter wallpaper
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 212, 224, 0.45)';
      const step = Math.max(14, 24 * this.zoom);
      for (let x = pLeft.x; x < pTop.x; x += step * 2) {
        ctx.fillRect(x, pTop.y - wallH, step, pLeft.y - (pTop.y - wallH) + 20);
      }
    }
    ctx.restore();

    // Right wall quad
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pRight.x, pRight.y);
    ctx.lineTo(pRight.x, pRight.y - wallH);
    ctx.lineTo(pTop.x, pTop.y - wallH);
    ctx.closePath();
    ctx.fillStyle = '#fff5f8';
    ctx.fill();
    if (this.wallRImg && this.wallRImg.naturalWidth > 0) {
      ctx.clip();
      ctx.drawImage(this.wallRImg, pTop.x, pTop.y - wallH, pRight.x - pTop.x, pRight.y - (pTop.y - wallH));
    } else {
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 224, 232, 0.45)';
      const step = Math.max(14, 24 * this.zoom);
      for (let x = pTop.x; x < pRight.x; x += step * 2) {
        ctx.fillRect(x, pTop.y - wallH, step, pRight.y - (pTop.y - wallH) + 20);
      }
    }
    ctx.restore();

    // Wall baseboard & corner trim
    ctx.strokeStyle = '#e7d2c8';
    ctx.lineWidth = Math.max(1.5, 2.5 * this.zoom);
    ctx.beginPath();
    ctx.moveTo(pLeft.x, pLeft.y - wallH);
    ctx.lineTo(pTop.x, pTop.y - wallH);
    ctx.lineTo(pRight.x, pRight.y - wallH);
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pTop.x, pTop.y - wallH);
    ctx.stroke();

    // Isometric floor tiles
    for (let tx = 0; tx < n; tx++) {
      for (let ty = 0; ty < n; ty++) {
        const w = roomTileToPx(tx, ty, n);
        const s = this.worldToScreen(w.px, w.py);
        if (this.floorImg && this.floorImg.naturalWidth > 0) {
          ctx.drawImage(this.floorImg, s.x - hw, s.y - hh, hw * 2, hh * 2);
        } else {
          ctx.beginPath();
          ctx.moveTo(s.x, s.y - hh);
          ctx.lineTo(s.x + hw, s.y);
          ctx.lineTo(s.x, s.y + hh);
          ctx.lineTo(s.x - hw, s.y);
          ctx.closePath();
          ctx.fillStyle = (tx + ty) % 2 === 0 ? '#fcecd9' : '#f7e1c8';
          ctx.fill();
        }
        if (this.editMode) {
          ctx.beginPath();
          ctx.moveTo(s.x, s.y - hh);
          ctx.lineTo(s.x + hw, s.y);
          ctx.lineTo(s.x, s.y + hh);
          ctx.lineTo(s.x - hw, s.y);
          ctx.closePath();
          ctx.strokeStyle = 'rgba(255, 78, 111, 0.28)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
  }

  private drawFurniture(ctx: CanvasRenderingContext2D, p: RoomPlacedItem, n: number): void {
    const w = roomTileToPx(p.x, p.y, n);
    const zLift = p.layer === 'wall' ? (p.z ?? 3) * 16 : 0;
    const s = this.worldToScreen(w.px, w.py + zLift);
    const selected = this.editMode && this.selectedSeq === p.seq;
    const entry = this.furnSprites.get(`${p.cd}:${p.direction}`);
    const z = this.zoom;

    let boxW = 68 * z;
    let boxH = 54 * z;
    let boxX = s.x - boxW / 2;
    let boxY = s.y - boxH + 14 * z;

    if (entry && entry.img.naturalWidth > 0) {
      const sw = entry.img.naturalWidth * 0.72 * z;
      const sh = entry.img.naturalHeight * 0.72 * z;
      boxW = sw;
      boxH = sh;
      boxX = s.x - sw / 2;
      boxY = s.y - sh + 18 * z;
      ctx.save();
      if (entry.flipX) {
        ctx.translate(s.x, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(entry.img, -sw / 2, boxY, sw, sh);
      } else {
        ctx.drawImage(entry.img, boxX, boxY, sw, sh);
      }
      ctx.restore();
    } else {
      // Clean pastel isometric furniture block with category code when CDN textures aren't cached in lab
      const cat = p.cd.slice(2, 4);
      const colors: Record<string, string> = {
        DO: '#e59a74',
        WD: '#88d4f7',
        AB: '#ff8da5',
        CH: '#7bd48f',
        TA: '#f2b86d',
        TB: '#f2b86d',
        BE: '#c19cf8',
        PL: '#68cb5c',
        TD: '#ffd4e0',
      };
      const fill = colors[cat] ?? '#9ec5fe';
      ctx.save();
      if (p.layer === 'floor') {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y - TILE_HALF_H * 0.9 * z);
        ctx.lineTo(s.x + TILE_HALF_W * 0.9 * z, s.y);
        ctx.lineTo(s.x, s.y + TILE_HALF_H * 0.9 * z);
        ctx.lineTo(s.x - TILE_HALF_W * 0.9 * z, s.y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        const bw = (cat === 'DO' ? 42 : 48) * z;
        const bh = (cat === 'DO' ? 76 : cat === 'BE' ? 38 : 42) * z;
        boxW = bw;
        boxH = bh;
        boxX = s.x - bw / 2;
        boxY = s.y - bh + 8 * z;
        ctx.fillStyle = fill;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, bw, bh, 8 * z);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${Math.max(9, Math.round(10 * z))}px 'Noto Sans Variable', sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cat, s.x, boxY + bh / 2);
      }
      ctx.restore();
    }

    if (selected) {
      ctx.save();
      ctx.strokeStyle = '#ff4e6f';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(boxX - 4, boxY - 4, boxW + 8, boxH + 8);
      ctx.restore();
    }

    if (this.editMode) {
      this.hitBoxes.push({ x: boxX - 4, y: boxY - 4, w: boxW + 8, h: boxH + 8, placed: p });
    }
  }

  private drawPet(ctx: CanvasRenderingContext2D, pet: PartyPetInfo): void {
    const s = this.worldToScreen(pet.px, pet.py);
    const z = this.zoom;
    ctx.save();
    ctx.fillStyle = '#ffe082';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.x, s.y - 16 * z, 15 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#6d4c00';
    ctx.font = `700 ${Math.max(10, Math.round(11 * z))}px 'Noto Sans Variable', sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`🐾 ${pet.name}`, s.x, s.y + 10 * z);
    ctx.restore();
  }

  private drawActor(ctx: CanvasRenderingContext2D, actor: RoomActorEntity, now: number): void {
    const s = this.worldToScreen(actor.px, actor.py);
    const scale = 0.44 * this.zoom;

    this.avatarEngine.setAppearance(actor.appearance);
    const drew = this.avatarEngine.draw(ctx, now, s.x, s.y, scale);
    if (!drew) {
      ctx.save();
      ctx.fillStyle = '#ffd7bd';
      ctx.beginPath();
      ctx.arc(s.x, s.y - 46 * this.zoom, 18 * this.zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const fontSize = Math.max(11, Math.round(11.5 * Math.min(1.15, this.zoom + 0.1)));
    ctx.font = `700 ${fontSize}px 'Noto Sans Variable', sans-serif`;
    const tw = ctx.measureText(actor.name).width;
    const pw = tw + 16;
    const ph = 20;
    const ny = s.y + 14 * this.zoom;

    ctx.save();
    ctx.fillStyle = actor.isLocal ? 'rgba(79, 184, 13, 0.94)' : 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = actor.isLocal ? '#ffffff' : '#dfd6cd';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(s.x - pw / 2, ny - ph / 2, pw, ph, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = actor.isLocal ? '#ffffff' : '#3c3430';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(actor.name, s.x, ny + 0.5);

    // Speech chat bubble above avatar
    const bubbleText = actor.chatText || actor.emoteText;
    if (bubbleText) {
      const isEmote = !actor.chatText;
      const by = s.y - 116 * this.zoom;
      const label = bubbleText.length > 42 ? `${bubbleText.slice(0, 41)}…` : bubbleText;
      const bw = Math.max(54, ctx.measureText(label).width + 22);
      const bh = 28;
      ctx.fillStyle = isEmote ? '#fff9db' : 'rgba(255, 255, 255, 0.98)';
      ctx.strokeStyle = isEmote ? '#f5a600' : '#4fb80d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(s.x - bw / 2, by - bh / 2, bw, bh, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isEmote ? '#8b5700' : '#263420';
      ctx.fillText(label, s.x, by + 0.5);
    }
    ctx.restore();

    if (!actor.isLocal && !this.editMode) {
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

    this.hitBoxes = [];
    const layout = this.layout;
    if (layout) {
      this.drawRoomCube(ctx, layout);

      // 1. Floor rugs (`floorItem`)
      for (const fi of layout.floorItem) {
        this.drawFurniture(ctx, fi, layout.tileSize);
      }
      // 2. Wall decor (`wallItem`)
      for (const wi of layout.wallItem) {
        this.drawFurniture(ctx, wi, layout.tileSize);
      }

      // Tap ripple
      if (this.ripple) {
        const age = (now - this.ripple.startedAt) / 600;
        if (age >= 1) {
          this.ripple = null;
        } else {
          const rs = this.worldToScreen(this.ripple.px, this.ripple.py);
          ctx.save();
          ctx.strokeStyle = `rgba(255, 78, 111, ${1 - age})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(rs.x, rs.y, (10 + age * 22) * this.zoom, (5 + age * 11) * this.zoom, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. Painter's depth-sorted furniture + pets + live avatars (descending py)
      type DrawItem = { py: number; draw: () => void };
      const drawList: DrawItem[] = [];
      for (const it of layout.item) {
        const pt = roomTileToPx(it.x, it.y, layout.tileSize);
        drawList.push({ py: pt.py, draw: () => this.drawFurniture(ctx, it, layout.tileSize) });
      }
      if (!this.editMode) {
        for (const pet of this.pets) {
          drawList.push({ py: pet.py, draw: () => this.drawPet(ctx, pet) });
        }
        for (const actor of this.actors.values()) {
          drawList.push({ py: actor.py, draw: () => this.drawActor(ctx, actor, now) });
        }
      }
      drawList.sort((a, b) => b.py - a.py);
      for (const d of drawList) d.draw();
    }

    ctx.restore();
    this.rafId = requestAnimationFrame(this.loop);
  }
}
