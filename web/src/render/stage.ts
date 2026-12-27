export type RendererBackend = 'webgl2' | 'canvas2d';

/**
 * Cross-platform stage canvas supporting WebGL2 with automatic Canvas2D fallback,
 * webglcontextlost recovery, HiDPI DPR scaling, and Pointer Events (touch + mouse).
 */
export class StageRenderer {
  readonly canvas: HTMLCanvasElement;
  backend: RendererBackend = 'canvas2d';

  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.initContext();
    this.bindInputs();
    this.resize();
    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.rafId = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private initContext(): void {
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: true,
        powerPreference: 'default',
      });
      if (gl) {
        this.gl = gl;
        this.ctx2d = null;
        this.backend = 'webgl2';
        return;
      }
    } catch {
      // Fallback to Canvas2D.
    }
    this.gl = null;
    this.ctx2d = this.canvas.getContext('2d');
    this.backend = 'canvas2d';
  }

  private handleResize = (): void => {
    this.resize();
  };

  private handleContextLost = (ev: Event): void => {
    ev.preventDefault();
    this.gl = null;
  };

  private handleContextRestored = (): void => {
    this.initContext();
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
      if (!prev) {
        return;
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.panX += dx;
        this.panY += dy;
      } else if (this.activePointers.size === 2) {
        const dist = this.computePinchDistance();
        if (this.lastPinchDist > 0 && dist > 0) {
          this.zoom = Math.max(0.5, Math.min(2.5, this.zoom * (dist / this.lastPinchDist)));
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
        this.zoom = Math.max(0.5, Math.min(2.5, this.zoom * factor));
      },
      { passive: false },
    );
  }

  private computePinchDistance(): number {
    if (this.activePointers.size < 2) {
      return 0;
    }
    const pts = Array.from(this.activePointers.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private frame = (ts: number): void => {
    this.resize();
    const t = ts * 0.001;

    if (this.gl) {
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      // Soft animated twilight backdrop confirming live WebGL2 render loop.
      const pulse = 0.018 * Math.sin(t * 0.8);
      gl.clearColor(0.11 + pulse, 0.08 + pulse * 0.5, 0.17 + pulse, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else if (this.ctx2d) {
      const ctx = this.ctx2d;
      const w = this.canvas.width;
      const h = this.canvas.height;
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#1e1530');
      grad.addColorStop(1, '#120d1f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    this.rafId = requestAnimationFrame(this.frame);
  };
}
