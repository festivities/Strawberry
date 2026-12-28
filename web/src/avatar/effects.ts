import type { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { animationUrl } from '../net/versions';
import { decodePng } from '../world/interior';
import { evaluateAniprojSymbol, parseAniprojXml, type AnSymbol } from './aniproj';

/** One `.aniproj` file with its pictures, loaded on first use: of the original's `animation/` tree, or of an item. */
export class EffectSet {
  private readonly cache: AssetCache;
  private readonly cdn: () => string;
  private readonly file: string;
  private readonly pictures: string;
  private readonly address: (path: string) => string;
  private symbols: Map<string, AnSymbol> | null | undefined;
  private readonly images = new Map<string, HTMLImageElement | null>();
  private readonly missing = new Set<string>();

  /** `file` and the picture folder (with its slash) are relative to `address`. */
  constructor(cache: AssetCache, cdn: () => string, file: string, pictures: string, address = animationUrl) {
    this.address = address;
    this.cache = cache;
    this.cdn = cdn;
    this.file = file;
    this.pictures = pictures;
  }

  private fetch(path: string): Promise<ArrayBuffer> {
    return this.cache.fetchBuffer(resolveAssetUrl(this.address(path), this.cdn()));
  }

  private load(): Map<string, AnSymbol> | null {
    if (this.symbols === undefined) {
      this.symbols = null;
      void this.fetch(this.file).then(
        (xml) => (this.symbols = parseAniprojXml(new TextDecoder().decode(xml))),
        () => undefined, // not served: the scene goes on without the effect
      );
    }
    return this.symbols;
  }

  private image(name: string): HTMLImageElement | null {
    const hit = this.images.get(name);
    if (hit !== undefined) return hit;
    this.images.set(name, null);
    void this.fetch(`${this.pictures}${name}`)
      .then((b) => decodePng(new Uint8Array(b)))
      .then((img) => this.images.set(name, img), () => this.missing.add(name));
    return null;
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

  /** Milliseconds one pass takes; 0 until loaded. */
  duration(symbol: string): number {
    const s = this.load()?.get(symbol);
    return s ? s.totalFrames * s.frameTimeMs : 0;
  }

  /** Draws a symbol around the canvas origin at `ms` since its start; a one-shot is gone after its last frame. */
  draw(ctx: CanvasRenderingContext2D, symbol: string, ms: number, loop = true): void {
    const symbols = this.load();
    if (!symbols || (!loop && ms >= this.duration(symbol))) return;
    for (const d of evaluateAniprojSymbol(symbols, symbol, Math.max(0, ms))) {
      const img = this.image(d.imageName);
      if (!img) continue;
      ctx.save();
      ctx.globalAlpha *= d.alpha;
      if (d.additive) ctx.globalCompositeOperation = 'lighter';
      ctx.transform(d.m[0], d.m[3], d.m[1], d.m[4], d.m[2], d.m[5]);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();
    }
  }
}

/**
 * The fishing pole in the hand, by clip [S]: the clip's `.avc` names a symbol of `avatar_effect_world`, node 7
 * (`r_arm_1`) and the offset (-11, -11).
 */
export const ROD_SYMBOLS: Readonly<Record<string, string>> = {
  fish_casting_1: '##fish_casting',
  fish_casting_2: '##fish_casting_2',
  fish_wait: '##fish_wait',
  fish_hit: '##fish_hit',
  fish_hiting: '##fish_hiting',
  fish_strike: '##fish_strike_rod',
  fish_success_1: '##fish_strike_rod',
  fish_fail: '##fish_fail_rod',
  fish_idle: '#fish_idle_rod',
};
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
export const ROD_NODE = 7;
export const ROD_OFFSET = -11;
