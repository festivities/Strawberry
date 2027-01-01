import { AssetCache } from '../net/cache';
import { resolveAssetUrl } from '../net/urls';
import { EffectSet } from '../avatar/effects';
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
  anis: InteriorAni[];
  /** Played while the object is in use [S] `PlayInteractionAnimation`: a water tile's fish, for one. */
  plays: InteriorAni[];
  /** `[I]` Those take the place of the loops. */
  playsAlone: boolean;
  /** The animation shows the whole object: its still picture is hidden [S] `UpdateAnimationDir` 0x29f036c. */
  replaced: boolean;
  /** It hides only while the object is in use [S] `sub_29F0588`: `ShowInteriorObjImage`. */
  hides: boolean;
  /** What the object is for [S] `CInObject::GetInteractionType` 0x29eef5c: 1 cleaned, 2 watered, 4 eaten, 5 a seat, 6 a bed, 7 a bath. */
  use: number;
  /** Where one sits or lies, from the object's own upper left corner, and how; null when one does not. */
  seat: { x: number; y: number; clip: string } | null;
  /** Where a button over the object stands, by direction, up and right from its corner; null: over its middle [S] `CInObject::GetIconPos` 0x29f0fa0. */
  icon: Array<{ x: number; y: number }> | null;
  height: number;
  /** The number behind `height`; what stands on the object is saved with it as `z`. */
  tall: number;
  /** Height of its top in world px, for the things that can stand on it; 0 when none can [S] `IsUpAble` 0x29eedd0. */
  top: number;
  /** It may stand on other things [S] `IsDownAble` 0x29eedf0. */
  small: boolean;
  /** 4: turns through all directions, 2: between the two front ones, else not at all [S] `RotateNext` 0x29eebcc. */
  turns: number;
  /** Number of repeating wall strip textures (1..3) for category 14 wallpapers [S] `CInObjectWallComposite::AddInSprite` 0x29e2700. */
  wallStrips: number;
}

/** `CInObjectStatic::st_fHeight` 0x3007840 [S] (indices 0..8: 0, 40, 60, 120, 200, 315, 400, 550, 700). */
const HEIGHTS = [0, 40, 60, 120, 200, 315, 400, 550, 700];

/** World-px point of a sitting avatar on an object whose back tile centre is `(cx, cy)` [S] `CInObject::GetInteractonPosition` 0x29f1058. */
export function interiorSeat(info: InteriorInfo, dir: number, cx: number, cy: number): { px: number; py: number } | null {
  if (!info.seat) return null;
  const w = (info.sizeX + info.sizeY) * 40 + 20;
  const h = info.height + (info.sizeX + info.sizeY) * 20 + 10;
  const corner = interiorCorner(info, cx, cy);
  const { x, y } = info.seat.x || info.seat.y ? info.seat : { x: w / 2, y: h / 2 };
  const turned = dir % 2 === 0 ? (info.sizeY - info.sizeX) * 40 : 0;
  return { px: corner.left + (dir <= 1 ? w - x : x) + turned, py: corner.bottom + h - y };
}

/** A looping symbol of the item's `.aniproj` for one direction, at `(x, y)` up from the object's own corner. */
export interface InteriorAni {
  dir: number;
  /** 0 behind layer 0, 1 over it, 3 behind layer 1, 2 over it [S] `CInObjectStatic::st_arrAniZorder` 0x3007830. */
  depth: number;
  x: number;
  y: number;
  symbol: string;
  /** How often it plays when the object is used; 0 is on and on. */
  times: number;
}

export interface InteriorLayer {
  img: HTMLImageElement;
  flip: boolean;
  layer: 0 | 1;
}

export interface InteriorSprite {
  effects: EffectSet | null;
  info: InteriorInfo;
  layers: InteriorLayer[];
}

export const INTERIOR_DIRS = ['fr', 'br', 'bl', 'fl'] as const;

/** [S] `CInObject::GetInteractionActionType` 0x29f7f80: 5 a seat, 13 always on the floor, 6 a bed, 7 a bath. */
function rest(type: number, high: boolean, x: number, y: number): InteriorInfo['seat'] {
  const clip = { 5: high ? 'sit_chair' : 'sit_field', 6: 'lie', 7: 'shower', 13: 'sit_field', 14: 'fish_idle' }[type];
  return clip ? { x, y, clip } : null;
}

export function parseInteriorInfo(text: string, category = 0): InteriorInfo | null {
  const raw = text.trim().split(';');
  const f = raw.map((v) => Number.parseInt(v, 10) || 0);
  if (f.length < 35) return null;
  // The picture names of the `.aniproj` come first, then the loops, then what plays while the object is in use.
  let at = 42 + (f[41] || 0);
  const list = (): InteriorAni[] => {
    const out: InteriorAni[] = [];
    const n = f[1] ? Math.min(f[at] || 0, 64) : 0;
    for (let r = at + 1; out.length < n; r += 7) {
      out.push({ dir: f[r], depth: f[r + 1], x: Number(raw[r + 2]) || 0, y: Number(raw[r + 3]) || 0, symbol: `IA_${f[r + 4]}`, times: f[r + 6] || 0 });
    }
    at += 1 + n * 7;
    return out;
  };
  const anis = list();
  const plays = list();
  const icon = f[2] >= 1 && f[at] ? [0, 1, 2, 3].map((d) => ({ x: f[at + 1 + 2 * d] || 0, y: f[at + 2 + 2 * d] || 0 })) : null;
  const wallStrips = f[17] >= 1 && f[17] <= 3 ? f[17] : 1;
  return { category, sizeX: f[4] || 1, sizeY: f[5] || 1, dirMask: f[18], offsets: f.slice(19, 35), anis, plays, playsAlone: (f[40] & 4) !== 0, replaced: (f[40] & 1) === 1, hides: (f[40] & 2) !== 0, use: f[35], seat: rest(f[35], f[9] !== 0, f[36], f[37]), icon, height: HEIGHTS[f[6]] ?? 0, tall: f[6], top: HEIGHTS[f[7]] ?? 0, small: f[8] !== 0, turns: f[11], wallStrips };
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

/** World-px corner of an object whose back tile centre is `(cx, cy)`; pictures and animations are placed from it. */
export function interiorCorner(info: InteriorInfo, cx: number, cy: number): { left: number; bottom: number } {
  return { left: cx - 40 - ((info.sizeY - 1) * 40 + 10), bottom: cy - 20 - (info.sizeX + info.sizeY - 2) * 20 };
}

/**
 * World-px point of a button over an object whose back tile centre is `(cx, cy)`: where its file says, else over the middle of
 * its tiles as high as its tallest picture [S] `CInObject::GetIconPos` 0x29f0fa0, `GetImageMiddleTopPosition` 0x29ef964,
 * `GetCenterBuildPosition` 0x29ef808.
 */
export function interiorIcon(info: InteriorInfo, dir: number, pictures: readonly number[], cx: number, cy: number): { px: number; py: number } {
  const corner = interiorCorner(info, cx, cy);
  const turned = dir % 2 === 0 ? (info.sizeY - info.sizeX) * 40 : 0;
  const at = info.icon?.[dir] ?? { x: (info.sizeX + info.sizeY) * 20 + 10 + turned, y: pictures.length ? Math.max(...pictures) : info.height };
  return { px: corner.left + at.x, py: corner.bottom + at.y };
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
  const corner = interiorCorner(info, cx, cy);
  return { left: corner.left + turned + offsets[layer * 8 + dir], bottom: corner.bottom + offsets[layer * 8 + 4 + dir] };
}

/** Tiles covered along x and y once turned. */
export function interiorFootprint(info: InteriorInfo, dir: number): { w: number; h: number } {
  return dir % 2 === 1 ? { w: info.sizeX, h: info.sizeY } : { w: info.sizeY, h: info.sizeX };
}

/** Sniffs PNG/JPEG/WebP/GIF magic bytes so Safari decodes JPEG profile uploads cleanly without an inaccurate MIME type. */
export function imageMime(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  return 'image/png';
}

export async function decodePng(bytes: ArrayBuffer | Uint8Array): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageMime(bytes) }));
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
  private readonly effects = new Map<string, EffectSet>();
  /** Objects still on their way. */
  pending = 0;
  private readonly cache: AssetCache;
  private readonly cdnHost: () => string;

  constructor(cache: AssetCache, cdnHost: () => string) {
    this.cache = cache;
    this.cdnHost = cdnHost;
  }

  /** `frame` 1 is a door standing open. */
  get(code: string, dir: number, frame: 0 | 1 = 0): InteriorSprite | null {
    const key = `${code}:${dir}:${frame}`;
    const hit = this.sprites.get(key);
    if (hit === undefined) {
      this.sprites.set(key, null);
      this.pending++;
      void this.load(code, dir, frame).then((s) => {
        this.pending--;
        this.sprites.set(key, s);
      });
    }
    return hit ?? null;
  }

  private async load(code: string, dir: number, frame: 0 | 1): Promise<InteriorSprite | null> {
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
          img: await decodePng(await fetchFile(frame ? f.file.replace('_a00', '_a01') : f.file)),
          flip: f.flip,
          layer: f.layer,
        })),
      );
      let effects: EffectSet | null = null;
      if ([...info.anis, ...info.plays].some((a) => a.dir === dir)) {
        effects = this.effects.get(code) ?? new EffectSet(this.cache, this.cdnHost, `${/\d+$/.exec(base)?.[0]}.aniproj`, '', (p) => `${base}/${p}`);
        this.effects.set(code, effects);
      }
      return layers.length || effects ? { info, layers, effects } : null;
    } catch {
      return null;
    }
  }
}
