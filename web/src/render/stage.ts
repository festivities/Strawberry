import { AvatarEngine, type AvatarAppearance } from '../avatar/avatarRenderer';

export type StageBackdrop = 'login' | 'home' | 'create' | 'closet';

/**
 * Cross-platform stage canvas supporting HiDPI DPR scaling, authentic LINE PLAY 10.1.0
 * scene backdrops (closet_bg, avatar_create_bg2, main_bg_home, common_bg_sky + clouds + grass,
 * fashionshop_deco_stage podium), live 60 FPS .avb avatar rendering, and Pointer Events.
 */
export class StageRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly avatarEngine = new AvatarEngine();

  private ctx2d: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private stageOffsetXRatio = 0.5;
  private stageOffsetYRatio = 0.68;
  private backdrop: StageBackdrop = 'login';
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private readonly bgImages = new Map<string, HTMLImageElement | null>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx2d = this.canvas.getContext('2d');
    this.bindInputs();
    this.preloadBackdrops();
    this.resize();
    window.addEventListener('resize', this.handleResize);
    this.rafId = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
  }

  setCdnHost(cdnHost: string): void {
    this.avatarEngine.setCdnHost(cdnHost);
  }

  setBackdrop(kind: StageBackdrop): void {
    this.backdrop = kind;
  }

  setAvatar(appearance: AvatarAppearance | null): void {
    this.avatarEngine.setAppearance(appearance);
  }

  setFraming(xRatio: number, yRatio: number): void {
    this.stageOffsetXRatio = xRatio;
    this.stageOffsetYRatio = yRatio;
  }

  resetCamera(): void {
    this.panX = 0;
    this.panY = 0;
    this.zoom = 1;
  }

  private preloadBackdrops(): void {
    const names = [
      'common_bg_sky.png',
      'common_bg_cloud.png',
      'common_bg_grass_01.png',
      'main_bg_home.png',
      'avatar_create_bg2.png',
      'closet_bg.png',
      'fashionshop_deco_stage.png',
    ];
    for (const name of names) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.bgImages.set(name, img);
      };
      img.onerror = () => {
        this.bgImages.set(name, null);
      };
      img.src = `/ui_assets/UIImage_hd/${name}`;
    }
  }

  private handleResize = (): void => {
    this.resize();
  };

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private bindInputs(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.lastPinchDist = this.computePinchDistance();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const prev = this.activePointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.panX += dx;
        this.panY += dy;
      } else if (this.activePointers.size === 2) {
        const dist = this.computePinchDistance();
        if (this.lastPinchDist > 0 && dist > 0) {
          this.zoom = Math.max(0.6, Math.min(2.2, this.zoom * (dist / this.lastPinchDist)));
        }
        this.lastPinchDist = dist;
      }
    });

    const release = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      this.lastPinchDist = this.computePinchDistance();
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.08 : 0.92;
        this.zoom = Math.max(0.6, Math.min(2.2, this.zoom * factor));
      },
      { passive: false },
    );
  }

  private computePinchDistance(): number {
    if (this.activePointers.size < 2) return 0;
    const pts = Array.from(this.activePointers.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private drawCover(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    areaX: number,
    areaY: number,
    areaW: number,
    areaH: number,
    alignY = 0.35,
  ): void {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const s = Math.max(areaW / iw, areaH / ih);
    const dw = iw * s;
    const dh = ih * s;
    const dx = areaX + (areaW - dw) * 0.5;
    const dy = areaY + (areaH - dh) * alignY;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, dpr: number): void {
    if (this.backdrop === 'login') {
      const sky = this.bgImages.get('common_bg_sky.png');
      if (sky) {
        this.drawCover(ctx, sky, 0, 0, w, h, 0.5);
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#54CCF0');
        g.addColorStop(1, '#31C4D5');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const grass = this.bgImages.get('common_bg_grass_01.png');
      const gh =
        grass && grass.naturalHeight > 0 ? Math.max(h * 0.14, grass.naturalHeight * dpr * 0.75) : 0;
      const cloud = this.bgImages.get('common_bg_cloud.png');
      if (cloud && cloud.naturalWidth > 0) {
        const ch = Math.max(h * 0.24, cloud.naturalHeight * dpr * 0.85);
        const cw = (cloud.naturalWidth / cloud.naturalHeight) * ch;
        const offset = -((t * 10 * dpr) % cw);
        const cy = h - gh * 0.72 - ch;
        ctx.save();
        ctx.globalAlpha = 0.92;
        for (let x = offset; x < w + cw; x += cw - 2) {
          ctx.drawImage(cloud, x, cy, cw, ch);
        }
        ctx.restore();
      }
      if (grass && grass.naturalWidth > 0 && gh > 0) {
        const gw = (grass.naturalWidth / grass.naturalHeight) * gh;
        for (let x = 0; x < w + gw; x += gw - 2) {
          ctx.drawImage(grass, x, h - gh, gw, gh);
        }
      }
      return;
    }

    if (this.backdrop === 'home') {
      const meadow = this.bgImages.get('main_bg_home.png');
      if (meadow) {
        this.drawCover(ctx, meadow, 0, 0, w, h, 0.5);
      } else {
        const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
        g.addColorStop(0, '#D4DF38');
        g.addColorStop(1, '#94C334');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      return;
    }

    if (this.backdrop === 'create') {
      const bg = this.bgImages.get('avatar_create_bg2.png');
      if (bg) {
        this.drawCover(ctx, bg, 0, 0, w, h, 0.25);
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#FF6093');
        g.addColorStop(1, '#FF7EA9');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      return;
    }

    // Closet / Face Shop / Colorant studio backdrop
    const closetBg = this.bgImages.get('closet_bg.png');
    if (closetBg) {
      // Frame the pastel baby-blue wall & peach tile floor nicely inside the avatar stage region
      const isDesktop = w / dpr > 860;
      const stageW = isDesktop ? w - 420 * dpr : w;
      const stageH = isDesktop ? h : h * 0.48;
      this.drawCover(ctx, closetBg, 0, 0, Math.max(stageW, w * 0.5), Math.max(stageH, h), 0.16);
      if (isDesktop && stageW < w) {
        // Clean continuation under the docked right panel
        ctx.fillStyle = '#F9D3C3';
        ctx.fillRect(stageW, 0, w - stageW, h);
      }
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#9AD9EA');
      g.addColorStop(0.38, '#B8E5F0');
      g.addColorStop(0.381, '#FAD3C3');
      g.addColorStop(1, '#F6C5B2');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private frame = (ts: number): void => {
    this.resize();
    const ctx = this.ctx2d;
    if (!ctx) {
      this.rafId = requestAnimationFrame(this.frame);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.width;
    const h = this.canvas.height;
    const t = ts * 0.001;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    this.drawBackdrop(ctx, w, h, t, dpr);

    const ox = w * this.stageOffsetXRatio + this.panX * dpr;
    const oy = h * this.stageOffsetYRatio + this.panY * dpr;
    const baseScale = Math.min(w, h) / 400;
    const drawScale = baseScale * this.zoom;

    // Draw the authentic LINE PLAY pink spotlight stage podium beneath the avatar in Creation & Closet
    if (this.backdrop === 'create' || this.backdrop === 'closet') {
      const podium = this.bgImages.get('fashionshop_deco_stage.png');
      if (podium && podium.naturalWidth > 0) {
        const pw = podium.naturalWidth * drawScale * 0.92;
        const ph = podium.naturalHeight * drawScale * 0.92;
        ctx.drawImage(podium, ox - pw * 0.5, oy - ph * 0.42, pw, ph);
      }
    }

    this.avatarEngine.draw(ctx, ts, ox, oy, drawScale);

    this.rafId = requestAnimationFrame(this.frame);
  };
}
