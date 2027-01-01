import type { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { animationUrl } from '../net/versions';
import { decodePng } from '../world/interior';
import { evaluateAniprojSymbol, parseAniprojXml, type AnDrawCmd, type AnSymbol } from './aniproj';

/** An empty picture that marks where the line begins [S] `AvActor::CallFunc_ToolAniNode` 0x29d88b0. */
const POLE_END = 'fish_node.png';

/** One `.aniproj` file with its pictures, loaded on first use: of the original's `animation/` tree, or of an item. */
/** One piece of a symbol, with its own turn, mirroring, fading and glow. */
export function paintPiece(ctx: CanvasRenderingContext2D, d: AnDrawCmd, img: HTMLImageElement | null | undefined): void {
  if (!img) return;
  ctx.save();
  ctx.globalAlpha *= d.alpha;
  if (d.additive) ctx.globalCompositeOperation = 'lighter';
  ctx.transform(d.m[0], d.m[3], d.m[1], d.m[4], d.m[2], d.m[5]);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();
}

export interface DiscCrop {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Source crop box for a circular portrait: head circle for Cherry's 260×260 whole-body render, centered cover otherwise. */
export function discCropBox(w: number, h: number, headCrop = false): DiscCrop {
  if (headCrop) {
    // Matches `.sb-ava-circle img[src*='/cherry/avatar/']` in styles.css (circle 30.5% at 49.5%, 37%).
    const r = 0.305 * Math.min(w, h);
    const d = Math.min(w, h, 2 * r);
    const sx = Math.max(0, Math.min(w - d, 0.495 * w - d / 2));
    const sy = Math.max(0, Math.min(h - d, 0.37 * h - d / 2));
    return { sx, sy, sw: d, sh: d };
  }
  const side = Math.min(w, h);
  return { sx: (w - side) / 2, sy: (h - side) / 2, sw: side, sh: side };
}

async function cutDisc(img: HTMLImageElement, size: number, headCrop = false): Promise<HTMLImageElement> {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('empty image');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.arc(size / 2, size / 2, size / 2, 0, 2 * Math.PI);
  ctx.clip();
  const { sx, sy, sw, sh } = discCropBox(w, h, headCrop);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
  const out = new Image();
  out.src = canvas.toDataURL('image/png');
  await out.decode();
  return out;
}

export function listedPictures(xml: string, file: string): Map<string, string> {
  const folder = file.slice(0, file.lastIndexOf('/') + 1);
  const found = new Map<string, string>();
  for (const [, path] of xml.matchAll(/<png\s+path="([^"]+)"/g)) {
    const from = path.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!from.startsWith('/') && !from.split('/').includes('..')) found.set(from.split('/').pop()!, folder + from);
  }
  return found;
}

export interface EffectSetHooks {
  decode?: (bytes: Uint8Array) => Promise<HTMLImageElement>;
  disc?: (img: HTMLImageElement, size: number, headCrop: boolean) => Promise<HTMLImageElement>;
  parse?: (xml: string) => Map<string, AnSymbol>;
}

export class EffectSet {
  private readonly cache: AssetCache;
  private readonly cdn: () => string;
  private readonly file: string;
  private readonly pictures: string;
  private readonly address: (path: string) => string;
  private readonly decode: (bytes: Uint8Array) => Promise<HTMLImageElement>;
  private readonly disc: (img: HTMLImageElement, size: number, headCrop: boolean) => Promise<HTMLImageElement>;
  private readonly parse: (xml: string) => Map<string, AnSymbol>;
  private symbols: Map<string, AnSymbol> | null | undefined;
  private failed = false;
  /** Where the file itself says each picture is, from its own place; the server adds some in a folder of its own. */
  private listed = new Map<string, string>();
  private readonly images = new Map<string, HTMLImageElement | null>();
  private readonly gen = new Map<string, number>();
  private readonly missing = new Set<string>();
  /** Where the last drawing had the mark at the end of a fishing pole, in pixels of the canvas. */
  tip: { x: number; y: number } | null = null;

  /** `file` and the picture folder (with its slash) are relative to `address`. */
  constructor(cache: AssetCache, cdn: () => string, file: string, pictures: string, address = animationUrl, hooks?: EffectSetHooks) {
    this.address = address;
    this.cache = cache;
    this.cdn = cdn;
    this.file = file;
    this.pictures = pictures;
    this.decode = hooks?.decode ?? decodePng;
    this.disc = hooks?.disc ?? cutDisc;
    this.parse = hooks?.parse ?? parseAniprojXml;
  }

  private nextGen(name: string): number {
    const v = (this.gen.get(name) ?? 0) + 1;
    this.gen.set(name, v);
    return v;
  }

  private fetch(path: string): Promise<ArrayBuffer> {
    return this.cache.fetchBuffer(resolveAssetUrl(this.address(path), this.cdn()));
  }

  private load(): Map<string, AnSymbol> | null {
    if (this.symbols === undefined) {
      this.symbols = null;
      void this.fetch(this.file).then(
        (data) => {
          const xml = new TextDecoder().decode(data);
          this.listed = listedPictures(xml, this.file);
          this.symbols = this.parse(xml);
        },
        () => {
          this.failed = true; // not served: the scene goes on without the effect
        },
      );
    }
    return this.symbols;
  }

  private image(name: string): HTMLImageElement | null {
    const hit = this.images.get(name);
    if (hit !== undefined) return hit;
    this.images.set(name, null);
    const v = this.nextGen(name);
    void this.fetch(this.listed.get(name) ?? `${this.pictures}${name}`)
      .then((b) => this.decode(new Uint8Array(b)))
      .then(
        (img) => {
          if (this.gen.get(name) === v) this.images.set(name, img);
        },
        () => {
          if (this.gen.get(name) === v) this.missing.add(name);
        },
      );
    return null;
  }

  /** Drops any picture in slot `name` without fetching the default placeholder; cancels any in-flight load for `name`. */
  clear(name: string): void {
    this.nextGen(name);
    this.images.set(name, null);
    this.missing.add(name);
  }

  /** Shows the picture at `path` in place of the one the symbols name; as a disc of `disc` pixels when given. */
  replace(name: string, path: string, disc = 0, options?: { headCrop?: boolean }): Promise<boolean> {
    const v = this.nextGen(name);
    this.missing.delete(name);
    // Claim the slot synchronously so `draw()` -> `image(name)` cannot race with a competing fetch for the default asset.
    this.images.set(name, null);
    return this.cache
      .fetchBuffer(resolveAssetUrl(path, this.cdn()))
      .then((b) => this.decode(new Uint8Array(b)))
      .then((img) => (disc ? this.disc(img, disc, Boolean(options?.headCrop)) : img))
      .then(
        (img) => {
          if (this.gen.get(name) === v) this.images.set(name, img);
          return true;
        },
        () => {
          if (this.gen.get(name) === v) this.missing.add(name);
          return false;
        },
      );
  }

  /** Writes something on the picture `name` wherever the symbols show it. */
  async paint(name: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): Promise<void> {
    while (this.symbols === undefined || (this.symbols === null && !this.failed)) {
      this.load();
      await new Promise((r) => setTimeout(r, 50));
    }
    const v = this.nextGen(name);
    this.images.set(name, null);
    const img = await this.fetch(this.listed.get(name) ?? `${this.pictures}${name}`).then((b) => this.decode(new Uint8Array(b))).catch(() => null);
    if (this.gen.get(name) !== v) return;
    if (!img) return void this.missing.add(name);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [img.naturalWidth, img.naturalHeight];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    draw(ctx, canvas.width, canvas.height);
    const out = new Image();
    out.src = canvas.toDataURL('image/png');
    await out.decode();
    if (this.gen.get(name) === v) this.images.set(name, out);
  }

  /** Whether these symbols can be drawn whole; starts loading what is missing. A picture that is not served counts as there. */
  ready(symbols: readonly string[]): boolean {
    const all = this.load();
    if (!all) return false;
    const todo = [...symbols];
    const seen = new Set<string>();
    let ok = true;
    for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
      if (seen.has(name)) continue;
      seen.add(name);
      if (/\.png$/i.test(name)) {
        const file = name.replace(/\\/g, '/').split('/').pop()!;
        if (!this.image(file) && !this.missing.has(file)) ok = false;
      } else for (const l of all.get(name)?.layers ?? []) for (const p of l.procs) if (p.key === 0) todo.push(...p.props.map((q) => q.sym));
    }
    return ok;
  }

  /** Like `ready()`, but also returns true once the `.aniproj` itself failed to load so callers never stall on a 404. */
  settled(symbols: readonly string[]): boolean {
    return this.failed || this.ready(symbols);
  }

  /** Milliseconds one pass takes; 0 until loaded. */
  duration(symbol: string): number {
    const s = this.load()?.get(symbol);
    return s ? s.totalFrames * s.frameTimeMs : 0;
  }

  /** Draws a symbol around the canvas origin at `ms` since its start; a one-shot is gone after its last frame. */
  draw(
    ctx: CanvasRenderingContext2D,
    symbol: string,
    ms: number,
    loop = true,
    cover?: { image: string; w: number; h: number },
  ): void {
    const symbols = this.load();
    if (!symbols || (!loop && ms >= this.duration(symbol))) return;
    for (const d of evaluateAniprojSymbol(symbols, symbol, Math.max(0, ms))) {
      if (d.imageName === POLE_END) {
        const m = ctx.getTransform();
        this.tip = { x: m.a * d.m[2] + m.c * d.m[5] + m.e, y: m.b * d.m[2] + m.d * d.m[5] + m.f };
        continue;
      }
      const img = this.image(d.imageName);
      if (cover && img && d.imageName === cover.image) {
        ctx.save();
        ctx.globalAlpha *= d.alpha;
        ctx.drawImage(img, -cover.w / 2, -cover.h / 2, cover.w, cover.h);
        ctx.restore();
        continue;
      }
      paintPiece(ctx, d, img);
    }
  }
}

/** Animals have the Garden's fishing clips only. */
export const ANIMAL_CLIPS: Readonly<Record<string, string>> = {
  fish_casting_1: 'nfish_throw_1',
  fish_casting_2: 'nfish_throw_2',
  fish_wait: 'nfish_wait',
  fish_hit: 'nfish_hit',
  fish_strike: 'nfish_hitting',
  fish_success_1: 'nfish_success',
  fish_fail: 'nfish_fail',
  fish_idle: 'nfish_idle',
};
