/**
 * Clean-room 1:1 parser for LINE PLAY `.mworldpack` isometric map archives.
 * Verified [S] against Cherry internal/thumbs/landscape_pack.go:
 *   - Magic: uint32 LE 0x20190712
 *   - World record: named zlib record
 *   - Sector records: uint32 count + named zlib records (`msector_*`)
 *     - Each sector: object count uint32 LE at offset 413, followed by 40-byte records at 417:
 *       idx (u32 @+0), itemId (u32 @+4), codeLen (u32 @+8), code (ASCII @+12),
 *       tx (f32 LE @+30), ty (f32 LE @+34)
 *   - Tile records: uint32 count + named zlib records (PNG atlases)
 */

export const MWORLDPACK_MAGIC = 0x20190712;

export interface MapPackObject {
  idx: number;
  code: string;
  tx: number;
  ty: number;
}

export interface ParsedWorldPack {
  worldName: string;
  objects: MapPackObject[];
  tileNames: string[];
  tiles: Map<string, Uint8Array>;
}

export type ZlibInflateFn = (compressed: Uint8Array) => Promise<Uint8Array>;

const asciiDecoder = new TextDecoder('ascii');

async function defaultInflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not available in this browser');
  }
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  await writer.write(new Uint8Array(compressed));
  await writer.close();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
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
    const tx = Math.round(view.getFloat32(o + 30, true) * 100) / 100;
    const ty = Math.round(view.getFloat32(o + 34, true) * 100) / 100;
    if (code) {
      out.push({ idx, code, tx, ty });
    }
  }
  return out;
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
  if (magic !== MWORLDPACK_MAGIC) {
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

  const objects: MapPackObject[] = [];
  const sortedNames = [...sectorMap.keys()].sort();
  for (const name of sortedNames) {
    const sBytes = sectorMap.get(name);
    if (sBytes) {
      objects.push(...parseSectorObjects(sBytes));
    }
  }

  return {
    worldName: worldRec.name,
    objects,
    tileNames,
    tiles,
  };
}
