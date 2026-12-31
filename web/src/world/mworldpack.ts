/**
 * Clean-room 1:1 parser for LINE PLAY `.mworldpack` isometric map archives.
 * Verified [S] against Cherry internal/thumbs/landscape_pack.go:
 *   - Magic: uint32 LE 0x20190712
 *   - World record: named zlib record
 *   - Sector records: uint32 count + named zlib records (`msector_*`)
 *     - Each sector: object count uint32 LE at offset 413, followed by 40-byte records at 417:
 *       idx (u32 @+0), itemId (u32 @+4), codeLen (u32 @+8), code (ASCII @+12),
 *       tx (f32 LE @+30), ty (f32 LE @+34), dir (u8 @+38), owned-by-this-sector flag (u8 @+39)
 *     - Header: magic, sector x/y (u16 @4/@6), tile count (u32 @9), palette indices + 1 (u8 @13)
 *   - World record header: see `parseWorldGround`
 *   - Tile records: uint32 count + named zlib records (PNG atlases)
 *   - Background music: uint32 count (0 or 1) + named zlib records (OGG), then lists that are not read: an animation file,
 *     its pictures, sounds of parades and fireworks, a JSON
 */

import { tileKey } from './iso';

export const MWORLDPACK_MAGIC = 0x20190712;
/** Earlier versions with the same records: Circle rooms and older Squares use them. */
const OLDER_PACKS: ReadonlySet<number> = new Set([0x20140207, 0x20161125, 0x20170728]);

export interface MapPackObject {
  idx: number;
  code: string;
  tx: number;
  ty: number;
  dir: number; // 0 fr, 1 br, 2 bl, 3 fl
  /** Parent object's `idx` when stacked on top of a map building (`MpObjManager::DepthSort` 0x2bd50f0 [S]). */
  parentIdx?: number;
}

/** Tile layer, collision and camera limits of a map (`MpLoader20190712::MpInfoWorld`). */
export interface WorldGround {
  width: number; // tiles
  height: number;
  spawnX: number;
  spawnY: number;
  minZoom: number;
  maxZoom: number;
  /** World px at each side that the camera keeps out of. */
  marginX: number;
  marginY: number;
  /** What shows beyond the map, as a CSS colour [S] `MpManager::GetBackgroundColor` 0x2ba00e0. */
  beyond: string;
  /** Atlas cell per tile (row-major), -1 where the map has no ground. */
  cells: Int16Array;
  /** Blocked tiles as `tileKey` values. */
  blocked: Set<number>;
}

export interface ParsedWorldPack {
  worldName: string;
  ground: WorldGround | null;
  objects: MapPackObject[];
  tileNames: string[];
  tiles: Map<string, Uint8Array>;
  /** The map's own music (OGG) [S] `NaLogicWorldMap::GetBGMFileName` 0x186b5f8. */
  music: Uint8Array | null;
}

export type ZlibInflateFn = (compressed: Uint8Array) => Promise<Uint8Array>;

const asciiDecoder = new TextDecoder('ascii');

async function defaultInflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  // Piped, never written then read: a record larger than the stream's buffer would wait on itself forever.
  const stream = new Blob([compressed as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function readU32LE(view: DataView, pos: number): [number, number] {
  if (pos < 0 || pos + 4 > view.byteLength) {
    throw new Error('Truncated .mworldpack');
  }
  return [view.getUint32(pos, true), pos + 4];
}

async function readPackRecord(
  bytes: Uint8Array,
  view: DataView,
  pos: number,
  inflate: ZlibInflateFn,
): Promise<{ name: string; data: Uint8Array; nextPos: number }> {
  let nameLen: number;
  [nameLen, pos] = readU32LE(view, pos);
  if (pos + nameLen > bytes.length) {
    throw new Error('Truncated .mworldpack record name');
  }
  let nameBytes = bytes.subarray(pos, pos + nameLen);
  const nul = nameBytes.indexOf(0);
  if (nul >= 0) nameBytes = nameBytes.subarray(0, nul);
  const name = asciiDecoder.decode(nameBytes);
  pos += nameLen;

  let uncompSize: number;
  let compSize: number;
  [uncompSize, pos] = readU32LE(view, pos);
  [compSize, pos] = readU32LE(view, pos);
  if (pos + compSize > bytes.length) {
    throw new Error(`Truncated .mworldpack record data for ${name}`);
  }
  const compressed = bytes.subarray(pos, pos + compSize);
  const data = await inflate(compressed);
  if (uncompSize > 0 && data.length !== uncompSize) {
    throw new Error(`Record ${name}: inflated ${data.length} B, expected ${uncompSize} B`);
  }
  return { name, data, nextPos: pos + compSize };
}

export function parseSectorObjects(sectorBytes: Uint8Array): MapPackObject[] {
  if (sectorBytes.length < 417) return [];
  const view = new DataView(sectorBytes.buffer, sectorBytes.byteOffset, sectorBytes.byteLength);
  const count = view.getUint32(413, true);
  const maxRecords = Math.floor((sectorBytes.length - 417) / 40);
  const n = Math.min(count, maxRecords);
  const out: MapPackObject[] = [];
  for (let k = 0; k < n; k++) {
    const o = 417 + 40 * k;
    const idx = view.getUint32(o, true);
    const codeLen = view.getUint32(o + 8, true);
    let codeBytes = sectorBytes.subarray(o + 12, Math.min(o + 12 + codeLen, sectorBytes.length));
    const nul = codeBytes.indexOf(0);
    if (nul >= 0) codeBytes = codeBytes.subarray(0, nul);
    const code = asciiDecoder.decode(codeBytes);
    const parentItemId = view.getUint32(o + 22, true);
    const parentIdx = view.getUint32(o + 26, true);
    const tx = Math.round(view.getFloat32(o + 30, true) * 100) / 100;
    const ty = Math.round(view.getFloat32(o + 34, true) * 100) / 100;
    if (code) {
      const obj: MapPackObject = { idx, code, tx, ty, dir: sectorBytes[o + 38] & 3 };
      if (parentIdx > 0 && parentItemId > 0) obj.parentIdx = parentIdx;
      out.push(obj);
    }
  }
  return out;
}

/**
 * World record [S]: magic, length-prefixed name, u16 sectors x/y, u16 sector tiles x/y, u16 tile w/h (80x40),
 * u16 atlas cell w/h (84x42), u16 camera margin x/y, f32 spawn x/y, u8 background r/g/b, f32 min/max zoom, u32, u32, u32 atlas count,
 * length-prefixed atlas name, u32 palette size, u16 palette[], u16 map w/h, u8 collision[w*h].
 * Collision blocks when `(v & 4) == 0 && (v & 3) != 0` (`MpPathManager::CheckLineCollision` 0x2ba994c).
 */
export function parseWorldGround(world: Uint8Array, sectors: Iterable<Uint8Array>): WorldGround | null {
  const v = new DataView(world.buffer, world.byteOffset, world.byteLength);
  try {
    let p = 8 + v.getUint32(4, true);
    const sectorW = v.getUint16(p + 4, true);
    const sectorH = v.getUint16(p + 6, true);
    const spawnX = v.getFloat32(p + 20, true);
    const spawnY = v.getFloat32(p + 24, true);
    const marginX = v.getUint16(p + 16, true);
    const marginY = v.getUint16(p + 18, true);
    const beyond = `rgb(${world[p + 28]}, ${world[p + 29]}, ${world[p + 30]})`;
    const minZoom = v.getFloat32(p + 31, true);
    const maxZoom = v.getFloat32(p + 35, true);
    p += 51;
    p += 4 + v.getUint32(p, true);
    const paletteSize = v.getUint32(p, true);
    const palette = p + 4;
    p = palette + paletteSize * 2;
    const width = v.getUint16(p, true);
    const height = v.getUint16(p + 2, true);
    p += 4;
    if (!width || !height || width > 255 || height > 255 || p + width * height > world.length) return null;

    const blocked = new Set<number>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = world[p + y * width + x];
        if ((c & 4) === 0 && (c & 3) !== 0) blocked.add(tileKey(x, y));
      }
    }

    const cells = new Int16Array(width * height).fill(-1);
    for (const s of sectors) {
      if (s.length < 13 + sectorW * sectorH) continue;
      const sv = new DataView(s.buffer, s.byteOffset, s.byteLength);
      const ox = sv.getUint16(4, true) * sectorW;
      const oy = sv.getUint16(6, true) * sectorH;
      for (let i = 0; i < sectorW * sectorH; i++) {
        const t = s[13 + i];
        const x = ox + (i % sectorW);
        const y = oy + Math.floor(i / sectorW);
        if (t && t <= paletteSize && x < width && y < height) {
          cells[y * width + x] = v.getUint16(palette + 2 * (t - 1), true);
        }
      }
    }
    return { width, height, spawnX, spawnY, minZoom, maxZoom, marginX, marginY, beyond, cells, blocked };
  } catch {
    return null; // truncated or unknown header: callers keep their fallback terrain
  }
}

export async function parseWorldPack(
  raw: ArrayBuffer | Uint8Array,
  inflate: ZlibInflateFn = defaultInflateZlib,
): Promise<ParsedWorldPack> {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.length < 8) {
    throw new Error('Buffer too small for .mworldpack');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== MWORLDPACK_MAGIC && !OLDER_PACKS.has(magic)) {
    throw new Error(`Invalid .mworldpack magic 0x${magic.toString(16)}`);
  }

  const worldRec = await readPackRecord(bytes, view, 4, inflate);
  let pos = worldRec.nextPos;

  let sectorCount: number;
  [sectorCount, pos] = readU32LE(view, pos);
  const sectorMap = new Map<string, Uint8Array>();
  for (let i = 0; i < sectorCount; i++) {
    const rec = await readPackRecord(bytes, view, pos, inflate);
    pos = rec.nextPos;
    sectorMap.set(rec.name, rec.data);
  }

  let tileCount: number;
  [tileCount, pos] = readU32LE(view, pos);
  const tileNames: string[] = [];
  const tiles = new Map<string, Uint8Array>();
  for (let i = 0; i < tileCount; i++) {
    const rec = await readPackRecord(bytes, view, pos, inflate);
    pos = rec.nextPos;
    if (!tiles.has(rec.name)) {
      tileNames.push(rec.name);
    }
    tiles.set(rec.name, rec.data);
  }

  let music: Uint8Array | null = null;
  if (pos + 4 <= bytes.length && view.getUint32(pos, true) > 0) {
    music = await readPackRecord(bytes, view, pos + 4, inflate).then((r) => r.data, () => null);
  }

  // An object that spans several sectors is listed in each of them under one idx.
  const byIdx = new Map<number, MapPackObject>();
  for (const [, sBytes] of [...sectorMap].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const obj of parseSectorObjects(sBytes)) {
      if (!byIdx.has(obj.idx)) byIdx.set(obj.idx, obj);
    }
  }
  const objects = [...byIdx.values()];

  return {
    worldName: worldRec.name,
    ground: parseWorldGround(worldRec.data, sectorMap.values()),
    objects,
    tileNames,
    tiles,
    music,
  };
}
