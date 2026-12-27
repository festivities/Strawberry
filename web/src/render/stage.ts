import { AvatarEngine, type AvatarAppearance } from '../avatar/avatarRenderer';

export type RendererBackend = 'canvas2d-hidpi';

/**
 * Cross-platform stage canvas supporting HiDPI DPR scaling, live 60 FPS animated
 * avatar rendering, and Pointer Events (touch pan/pinch + mouse drag/wheel).
 */
export class StageRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly avatarEngine = new AvatarEngine();
  readonly backend: RendererBackend = 'canvas2d-hidpi';

  private ctx2d: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private stageOffsetXRatio = 0.5;
  private stageOffsetYRatio = 0.66;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx2d = this.canvas.getContext('2d');
    this.bindInputs();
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
          this.zoom = Math.max(0.55, Math.min(2.4, this.zoom * (dist / this.lastPinchDist)));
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
        this.zoom = Math.max(0.55, Math.min(2.4, this.zoom * factor));
      },
      { passive: false },
    );
  }

  private computePinchDistance(): number {
    if (this.activePointers.size < 2) return 0;
    const pts = Array.from(this.activePointers.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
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

    // Soft studio gradient backdrop
    const grad = ctx.createRadialGradient(
      w * this.stageOffsetXRatio,
      h * (this.stageOffsetYRatio - 0.14),
      20 * dpr,
      w * this.stageOffsetXRatio,
      h * 0.5,
      Math.max(w, h) * 0.78,
    );
    const pulse = Math.round(6 * Math.sin(t * 0.9));
    grad.addColorStop(0, `rgb(${54 + pulse}, ${38 + pulse}, ${82 + pulse})`);
    grad.addColorStop(0.55, '#221938');
    grad.addColorStop(1, '#120d1f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle studio floor spotlight ellipse
    const ox = w * this.stageOffsetXRatio + this.panX * dpr;
    const oy = h * this.stageOffsetYRatio + this.panY * dpr;
    const baseScale = Math.min(w, h) / 420;
    const drawScale = baseScale * this.zoom;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 182, 210, 0.09)';
    ctx.beginPath();
    ctx.ellipse(ox, oy - 4 * drawScale, 76 * drawScale, 20 * drawScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Render live animated avatar rig
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    this.avatarEngine.draw(ctx, ts, ox, oy, drawScale);

    this.rafId = requestAnimationFrame(this.frame);
  };
}
