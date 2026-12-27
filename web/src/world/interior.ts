import { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { itemAssetBasePath } from '../avatar/itemcode';

/**
 * Placed furniture and map props (`ArtsIn::CInObject`), shared by Garden, Square and My Room.
 * [S] field order `SbItemTableLoader_Interior_v0` 0x2adf068, file choice `CInObjectStatic::MakeInteriorFilename`
 * 0x29e0588, placement `CalculateImageOffset` 0x29df888 + `CalculateSpriteOffset` 0x29df934 + `AddInSprite` 0x29f4974.
 */
export interface InteriorInfo {
  category: number;
  sizeX: number;
  sizeY: number;
  dirMask: number; // two bits per direction: layer 0, layer 1
  offsets: number[]; // x0[4], y0[4], x1[4], y1[4]
}

export interface InteriorLayer {
  img: HTMLImageElement;
  flip: boolean;
  layer: 0 | 1;
}

export interface InteriorSprite {
  info: InteriorInfo;
  layers: InteriorLayer[];
}

export const INTERIOR_DIRS = ['fr', 'br', 'bl', 'fl'] as const;

export function parseInteriorInfo(text: string, category = 0): InteriorInfo | null {
  const f = text.trim().split(';').map((v) => Number.parseInt(v, 10) || 0);
  if (f.length < 35) return null;
  return { category, sizeX: f[4] || 1, sizeY: f[5] || 1, dirMask: f[18], offsets: f.slice(19, 35) };
}

/** The layer files of a direction; a missing direction borrows its mirror (fr<->fl, br<->bl). */
export function interiorFiles(mask: number, dir: number): Array<{ file: string; flip: boolean; layer: 0 | 1 }> {
  const has = (d: number, l: number) => ((mask >> (2 * d + l)) & 1) !== 0;
  const mirror = 3 - dir;
  const out: Array<{ file: string; flip: boolean; layer: 0 | 1 }> = [];
  const own = has(dir, 0) || has(dir, 1);
  for (const layer of [0, 1] as const) {
    const d = own ? dir : mirror;
    if (has(d, layer)) out.push({ file: `${INTERIOR_DIRS[d]}_l${layer}_a00.png`, flip: !own, layer });
  }
  return out;
}

/** World-px left and bottom edge of an object's layer whose back tile centre is `(cx, cy)`. */
export function interiorOrigin(
  info: InteriorInfo,
  dir: number,
  layer: 0 | 1,
  cx: number,
  cy: number,
): { left: number; bottom: number } {
  const { sizeX, sizeY, offsets } = info;
  const turned = dir % 2 === 0 ? (sizeY - sizeX) * 40 : 0;
  return {
    left: cx - 40 - ((sizeY - 1) * 40 + 10) + turned + offsets[layer * 8 + dir],
    bottom: cy - 20 - (sizeX + sizeY - 2) * 20 + offsets[layer * 8 + 4 + dir],
  };
}

/** Tiles covered along x and y once turned. */
export function interiorFootprint(info: InteriorInfo, dir: number): { w: number; h: number } {
  return dir % 2 === 1 ? { w: info.sizeX, h: info.sizeY } : { w: info.sizeY, h: info.sizeX };
}

export async function decodePng(bytes: ArrayBuffer | Uint8Array): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Loads and keeps object sprites by code and direction. `get` starts the load and returns null until it is ready. */
export class InteriorSprites {
  private readonly sprites = new Map<string, InteriorSprite | null>();
  private readonly cache: AssetCache;
  private readonly cdnHost: () => string;

  constructor(cache: AssetCache, cdnHost: () => string) {
    this.cache = cache;
    this.cdnHost = cdnHost;
  }

  get(code: string, dir: number): InteriorSprite | null {
    const key = `${code}:${dir}`;
    const hit = this.sprites.get(key);
    if (hit === undefined) {
      this.sprites.set(key, null);
      void this.load(code, dir).then((s) => this.sprites.set(key, s));
    }
    return hit ?? null;
  }

  private async load(code: string, dir: number): Promise<InteriorSprite | null> {
    const base = itemAssetBasePath(code);
    if (!base) return null;
    const fetchFile = (file: string) => this.cache.fetchBuffer(resolveAssetUrl(`${base}/${file}`, this.cdnHost()));
    try {
      const info = parseInteriorInfo(
        new TextDecoder().decode(await fetchFile('1409_iteminfo.artsitem')),
        Math.floor((Number(/_(\d+)$/.exec(base)?.[1] ?? 0) % 1e7) / 1e5),
      );
      if (!info) return null;
      const layers = await Promise.all(
        interiorFiles(info.dirMask, dir).map(async (f) => ({
          img: await decodePng(await fetchFile(f.file)),
          flip: f.flip,
          layer: f.layer,
        })),
      );
      return layers.length ? { info, layers } : null;
    } catch {
      return null;
    }
  }
}
