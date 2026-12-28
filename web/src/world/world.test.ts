import { describe, expect, it } from 'vitest';
import { findTilePath, gardenPxToTile, gardenTileToPx, tileKey, depthSort } from './iso';
import { MWORLDPACK_MAGIC, parseWorldPack } from './mworldpack';
import {
  decodeFootprintList,
  decodeGatherInfo,
  decodeNpcList,
  decodeRemotePlayers,
} from '../net/gardenWs';
import { pbBytes, pbConcat, pbString, pbVarint } from '../net/proto';

async function compressZlib(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  await writer.write(new Uint8Array(raw));
  await writer.close();
  const reader = cs.readable.getReader();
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

async function buildPackRecord(name: string, raw: Uint8Array): Promise<Uint8Array> {
  const nameBytes = new TextEncoder().encode(name);
  const comp = await compressZlib(raw);
  const out = new Uint8Array(4 + nameBytes.length + 8 + comp.length);
  const view = new DataView(out.buffer);
  let off = 0;
  view.setUint32(off, nameBytes.length, true);
  off += 4;
  out.set(nameBytes, off);
  off += nameBytes.length;
  view.setUint32(off, raw.length, true);
  off += 4;
  view.setUint32(off, comp.length, true);
  off += 4;
  out.set(comp, off);
  return out;
}

describe('Garden isometric projection & pathfinder', () => {
  it('matches Cherry gardenPx 1:1 and inverts cleanly', () => {
    expect(gardenTileToPx(30, 39)).toEqual({ px: 2040, py: 1000 });
    expect(gardenTileToPx(34, 36)).toEqual({ px: 2320, py: 980 });

    const backOwner = gardenPxToTile(2040, 1000);
    expect(backOwner.tx).toBeCloseTo(30, 5);
    expect(backOwner.ty).toBeCloseTo(39, 5);

    const backVisitor = gardenPxToTile(2320, 980);
    expect(backVisitor.tx).toBeCloseTo(34, 5);
    expect(backVisitor.ty).toBeCloseTo(36, 5);
  });

  it('finds a path around blocked tiles', () => {
    const blocked = new Set<number>([tileKey(31, 39), tileKey(31, 38), tileKey(31, 40)]);
    const path = findTilePath({ tx: 30, ty: 39 }, { tx: 33, ty: 39 }, blocked);
    expect(path.length).toBeGreaterThan(0);
    expect(path[path.length - 1]).toEqual({ tx: 33, ty: 39 });
    for (const step of path) {
      expect(blocked.has(tileKey(step.tx, step.ty))).toBe(false);
    }
  });
});

describe('.mworldpack binary parser', () => {
  it('parses magic, sector 40-byte object records, and tile PNG records', async () => {
    // Build synthetic msector with 1 object at (tx=32.5, ty=37.25)
    const sector = new Uint8Array(417 + 40);
    const sv = new DataView(sector.buffer);
    sv.setUint32(413, 1, true);
    sv.setUint32(417, 77, true); // idx
    sv.setUint32(417 + 8, 9, true); // codeLen
    sector.set(new TextEncoder().encode('RUOT00001'), 417 + 12);
    sv.setFloat32(417 + 30, 32.5, true);
    sv.setFloat32(417 + 34, 37.25, true);
    sector[417 + 38] = 3;

    const worldRec = await buildPackRecord('garden_test.mworld', new Uint8Array([1, 2, 3, 4]));
    const sectorRec = await buildPackRecord('msector_0_0', sector);
    const tileRec = await buildPackRecord('floor.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));

    const magic = new Uint8Array(4);
    new DataView(magic.buffer).setUint32(0, MWORLDPACK_MAGIC, true);
    const one = new Uint8Array(4);
    new DataView(one.buffer).setUint32(0, 1, true);

    const pack = pbConcat(magic, worldRec, one, sectorRec, one, tileRec);
    const parsed = await parseWorldPack(pack);
    expect(parsed.worldName).toBe('garden_test.mworld');
    expect(parsed.objects).toEqual([{ idx: 77, code: 'RUOT00001', tx: 32.5, ty: 37.25, dir: 3 }]);
    expect(parsed.tileNames).toEqual(['floor.png']);
    expect(parsed.tiles.get('floor.png')?.[0]).toBe(0x89);
  });
});

describe('.mworldpack inflate', () => {
  it('reads records far larger than a stream buffer', async () => {
    const big = new Uint8Array(400_000).map((_, i) => (i * 31) % 251);
    const u32 = (n: number) => new Uint8Array(new Uint32Array([n]).buffer);
    const pack = pbConcat(
      u32(MWORLDPACK_MAGIC),
      await buildPackRecord('w', new Uint8Array([1])),
      u32(0),
      u32(1),
      await buildPackRecord('tile_1.png', big),
    );
    expect((await parseWorldPack(pack)).tiles.get('tile_1.png')).toEqual(big);
  });

  it("finds the map's music after the tiles, and does without", async () => {
    const u32 = (n: number) => new Uint8Array(new Uint32Array([n]).buffer);
    const start = pbConcat(u32(MWORLDPACK_MAGIC), await buildPackRecord('w', new Uint8Array([1])), u32(0), u32(0));
    const song = new Uint8Array([79, 103, 103, 83]);
    expect((await parseWorldPack(pbConcat(start, u32(1), await buildPackRecord('BGM_x.ogg', song), u32(0)))).music).toEqual(song);
    expect((await parseWorldPack(pbConcat(start, u32(0)))).music).toBeNull();
    expect((await parseWorldPack(start)).music).toBeNull();
  });

  it('reads the versions of older Squares and Circle rooms, and no others', async () => {
    const u32 = (n: number) => new Uint8Array(new Uint32Array([n]).buffer);
    const rest = pbConcat(await buildPackRecord('w', new Uint8Array([1])), u32(0), u32(0));
    for (const magic of [0x20140207, 0x20161125, 0x20170728]) {
      expect((await parseWorldPack(pbConcat(u32(magic), rest))).worldName).toBe('w');
    }
    await expect(parseWorldPack(pbConcat(u32(0x20140203), rest))).rejects.toThrow('magic');
  });
});

describe('Garden Agent 10 protobuf decoders', () => {
  it('decodes remote players, NPCs, gather status, and footprint rows', () => {
    const key = pbConcat(pbVarint(1, 1), pbVarint(2, 11));
    const av = pbConcat(pbString(1, 'Peach'), pbVarint(2, 2), pbString(7, '1'));
    const pos = pbConcat(pbVarint(1, 2320), pbVarint(2, 980));
    const player = pbConcat(pbBytes(1, key), pbBytes(2, av), pbBytes(3, pbBytes(1, pos)));
    const relay = pbConcat(pbVarint(1, 0), pbBytes(2, player));

    const players = decodeRemotePlayers(relay);
    expect(players).toHaveLength(1);
    expect(players[0]).toMatchObject({ aid: '11', name: 'Peach', gender: 'FEMALE', px: 2320, py: 980 });

    const npcApp = pbConcat(pbVarint(1, 0x302000a), pbVarint(5, 3));
    const interior = pbConcat(pbBytes(1, npcApp), pbString(5, 'GUFT00001'));
    const npc = pbConcat(pbVarint(1, 10), pbBytes(2, interior), pbBytes(3, pbConcat(pbVarint(1, 2040), pbVarint(2, 1000))));
    const npcList = pbBytes(1, pbBytes(3, npc));
    const npcs = decodeNpcList(npcList);
    expect(npcs).toHaveLength(1);
    expect(npcs[0]).toMatchObject({ serial: 10, npcIndex: 0x302000a, hostCode: 'GUFT00001', px: 2040, py: 1000 });

    const gInfo = decodeGatherInfo(
      pbConcat(pbVarint(1, 2), pbVarint(2, 5), pbVarint(3, 5), pbVarint(6, 30), pbVarint(7, 1)),
    );
    expect(gInfo).toMatchObject({ kind: 2, rest: 5, max: 5, canGather: true });

    const fpRow = pbConcat(
      pbVarint(1, 1),
      pbBytes(2, pbConcat(pbVarint(1, 11), pbString(2, 'Peach'))),
      pbVarint(3, 45),
      pbVarint(4, 1),
    );
    const fps = decodeFootprintList(pbBytes(3, fpRow));
    expect(fps).toEqual([{ isNew: true, aid: '11', name: 'Peach', elapsedSec: 45, messageId: 1 }]);
  });
});

describe('depth of objects', () => {
  const order = (boxes: Record<string, [number, number, number, number]>) =>
    depthSort(Object.keys(boxes), (k) => ({ x0: boxes[k][0], y0: boxes[k][1], x1: boxes[k][2], y1: boxes[k][3] })).join(' ');

  it('puts a big thing before the long one beside it, whatever their tile numbers', () => {
    // The house of a dark Garden and the strip of forest that ran over its moon.
    expect(order({ house: [25, 30, 32, 37], forest: [23, 35, 23, 46] })).toBe('forest house');
    expect(order({ forest: [23, 35, 23, 46], house: [25, 30, 32, 37] })).toBe('forest house');
  });

  it('goes from the back corner of the map to the front', () => {
    expect(order({ c: [9, 9, 9, 9], a: [1, 1, 2, 2], b: [4, 4, 6, 6] })).toBe('a b c');
  });
});
