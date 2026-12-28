/**
 * A full-page scene of the original: a canvas, and over it a page in the original's points (320 wide, at least 480 high)
 * scaled to fit. Returns the scale.
 */
export function fitStage(canvas: HTMLCanvasElement, stage: HTMLElement): number {
  const { innerWidth: w, innerHeight: h } = window;
  const s = Math.min(w / 320, h / 480);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  stage.style.height = `${h / s}px`;
  stage.style.transform = `translate(${(w - 320 * s) / 2}px, 0) scale(${s})`;
  stage.style.setProperty('--s', String(s));
  return s;
}

/** Clears the canvas and sets it to points around the middle of the page, y down, clipped to the stage. Returns the height. */
export function beginStage(ctx: CanvasRenderingContext2D, scale: number): number {
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const k = (width / window.innerWidth) * scale;
  ctx.setTransform(k, 0, 0, k, width / 2, height / 2);
  return window.innerHeight / scale;
}
