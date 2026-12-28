import type { AssetCache } from '../net/cache';
import { itemAssetBasePath } from '../avatar/itemcode';
import { resolveAssetUrl } from '../net/urls';
import { decodePng } from './interior';

/**
 * What a Garden's "Mood" item lays behind the map [S] `MpBgLayer::SetPatternItem` 0x2bd2b00: a colour,
 * and over it the rows of `pattern_1.png`, fixed to the screen from its upper left corner.
 */
export interface WallpaperInfo {
  colour: string;
  rows: Array<{ w: number; h: number }>;
}

/** Fields: two zeros, a version, r, g, b, whether there is a picture, its rows, height and width of each. */
export function parseWallpaper(text: string): WallpaperInfo | null {
  const f = text.trim().split(';').map(Number);
  const colour = f.slice(3, 6);
  if (colour.length < 3 || !colour.every((c) => c >= 0 && c <= 255)) return null;
  const rows: WallpaperInfo['rows'] = [];
  for (let i = 0; f[6] && i < Math.min(f[7] || 0, 64); i++) {
    const [h, w] = f.slice(8 + 2 * i);
    if (!(h > 0 && w > 0)) break;
    rows.push({ w, h });
  }
  return { colour: `rgb(${colour.join(', ')})`, rows };
}

/** [S] `MpBgPatternLayer::MpBgPatternLayer` 0x2bd1e64: without an item. */
const PLAIN = 'rgb(89, 85, 79)';

export class Wallpaper {
  private code = '';
  private info: WallpaperInfo | null = null;
  private img: HTMLImageElement | null = null;
  private readonly cache: AssetCache;
  private readonly cdnHost: () => string;

  constructor(cache: AssetCache, cdnHost: () => string) {
    this.cache = cache;
    this.cdnHost = cdnHost;
  }

  /** `code` is empty when the Garden has none. */
  use(code: string): void {
    if (code === this.code) return;
    this.code = code;
    this.info = this.img = null;
    if (code) void this.load(code).catch(() => undefined); // stays plain
  }

  private async load(code: string): Promise<void> {
    const base = itemAssetBasePath(code);
    if (!base) return;
    const file = (name: string) => this.cache.fetchBuffer(resolveAssetUrl(`${base}/${name}`, this.cdnHost()));
    const info = parseWallpaper(new TextDecoder().decode(await file('1409_iteminfo.artsitem')));
    const img = info?.rows.length ? await decodePng(await file('pattern_1.png')).catch(() => null) : null;
    if (code !== this.code) return;
    this.info = info;
    this.img = img;
  }

  draw(ctx: CanvasRenderingContext2D, width: number, height: number, scale: number): void {
    const { info, img } = this;
    ctx.fillStyle = info?.colour ?? PLAIN;
    ctx.fillRect(0, 0, width, height);
    if (!info || !img) return;
    for (let y = 0, i = 0; y < height; i++) {
      const at = i % info.rows.length;
      const { w, h } = info.rows[at];
      const top = info.rows.slice(0, at).reduce((sum, r) => sum + r.h, 0);
      for (let x = 0; x < width; x += w * scale) ctx.drawImage(img, 0, top, w, h, x, y, w * scale, h * scale);
      y += h * scale;
    }
  }
}
