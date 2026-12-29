import { describe, expect, it } from 'vitest';
import { interiorFiles, interiorOrigin, parseInteriorInfo } from './interior';
import { wrapText } from './isoView';
import { WALK_SPEED, dir4, nativeScale, simplifyPath, squareTileToPx, tileKey } from './iso';
import { parseWorldGround } from './mworldpack';
import { floorCell, wallOrigin } from './roomRenderer';

describe('native walking', () => {
  it('moves 5 px per 20 ms (SbActor::GetSpeedFromNextPos)', () => {
    expect(WALK_SPEED).toBeCloseTo(5 / 0.02);
  });

  it('faces like CalcDir4WithTargetPos', () => {
    expect([dir4(1, -1), dir4(1, 1), dir4(-1, 1), dir4(-1, -1)]).toEqual([0, 1, 2, 3]);
    expect(dir4(5, 0)).toBe(0);
    expect(dir4(0, 0)).toBe(3);
  });

  it('collapses an open path to one segment and bends around a wall', () => {
    const steps = [1, 2, 3, 4].map((i) => ({ tx: i, ty: i }));
    expect(simplifyPath({ tx: 0, ty: 0 }, steps, new Set())).toEqual([{ tx: 4, ty: 4 }]);
    const around = [{ tx: 0, ty: 1 }, { tx: 0, ty: 2 }, { tx: 1, ty: 2 }, { tx: 2, ty: 2 }, { tx: 2, ty: 1 }, { tx: 2, ty: 0 }];
    const bent = simplifyPath({ tx: 0, ty: 0 }, around, new Set([tileKey(1, 0), tileKey(1, 1)]));
    expect(bent.length).toBeGreaterThan(1);
    expect(bent[bent.length - 1]).toEqual({ tx: 2, ty: 0 });
  });

  it('shows 640 world px across a phone', () => {
    expect(nativeScale(390, 844)).toBeCloseTo(390 / 640);
    expect(nativeScale(1440, 900)).toBeCloseTo(900 / 960);
  });
});

describe('placed objects', () => {
  const water = '0;1;3;128;3;3;1;0;1;0;0;1;0;0;0;0;0;0;64;0;0;0;9;0;0;0;1;0;0;0;0;0;0;0;0;1';

  it('centres a 3x3 floor sprite on its tiles', () => {
    const info = parseInteriorInfo(water)!;
    expect(info).toMatchObject({ sizeX: 3, sizeY: 3, dirMask: 64 });
    const back = squareTileToPx(36, 54, 60);
    const front = squareTileToPx(38, 56, 60);
    const at = interiorOrigin(info, 3, 0, back.px, back.py);
    expect(at.left + 242 / 2).toBeCloseTo(back.px, 0); // the art is 242 px wide
    expect(at.bottom).toBeCloseTo(front.py - 20 + 1, 0);
  });

  it('mirrors a missing direction', () => {
    expect(interiorFiles(64, 3)).toEqual([{ file: 'fl_l0_a00.png', flip: false, layer: 0 }]);
    expect(interiorFiles(64, 0)).toEqual([{ file: 'fl_l0_a00.png', flip: true, layer: 0 }]);
    expect(interiorFiles(0b11, 0).map((f) => f.file)).toEqual(['fr_l0_a00.png', 'fr_l1_a00.png']);
  });
});

describe('room surfaces', () => {
  it('lays an eight-cell floor pattern', () => {
    expect([0, 1, 2, 3].map((x) => floorCell(x, 0, 8))).toEqual([0, 1, 4, 5]);
    expect(floorCell(0, 1, 8)).toBe(2);
  });

  it('stands a four-row door (z 3) on the floor of the right wall', () => {
    const corner = { px: 480, py: 480 };
    expect(wallOrigin(corner, { tx: 5, ty: 0, dir: 3 }, 3, 2, 4)).toEqual({ left: 680, bottom: 340 });
    expect(wallOrigin(corner, { tx: 0, ty: 5, dir: 0 }, 3, 2, 4)).toEqual({ left: 200, bottom: 340 });
  });
});

describe('map ground', () => {
  it('reads palette cells, spawn, zoom limits and collision', () => {
    const w = new Uint8Array(8 + 5 + 51 + 4 + 2 + 4 + 4 + 4 + 4);
    const v = new DataView(w.buffer);
    v.setUint32(4, 5, true);
    const p = 13;
    [1, 1, 2, 2].forEach((n, i) => v.setUint16(p + i * 2, n, true));
    v.setUint16(p + 16, 960, true);
    v.setUint16(p + 18, 20, true);
    w.set([89, 85, 79], p + 28);
    v.setFloat32(p + 20, 1, true);
    v.setFloat32(p + 31, 0.5, true);
    v.setFloat32(p + 35, 1.5, true);
    v.setUint32(p + 51, 2, true); // atlas name length
    v.setUint32(p + 57, 2, true); // palette size
    v.setUint16(p + 61, 7, true);
    v.setUint16(p + 63, 9, true);
    v.setUint16(p + 65, 2, true);
    v.setUint16(p + 67, 2, true);
    w.set([0, 1, 5, 2], p + 69);
    const sector = new Uint8Array(13 + 4);
    sector.set([1, 0, 2, 1], 13);
    const g = parseWorldGround(w, [sector])!;
    expect([...g.cells]).toEqual([7, -1, 9, 7]);
    expect([...g.blocked]).toEqual([tileKey(1, 0), tileKey(1, 1)]);
    expect(g).toMatchObject({ spawnX: 1, minZoom: 0.5, maxZoom: 1.5, marginX: 960, marginY: 20, beyond: 'rgb(89, 85, 79)' });
  });

  it('refuses a truncated record', () => {
    expect(parseWorldGround(new Uint8Array(20), [])).toBeNull();
  });
});

describe('speech bubble text', () => {
  it('wraps words, long runs and scripts without spaces', () => {
    const m = (t: string) => t.length;
    expect(wrapText('hello big world', 9, m)).toEqual(['hello big', 'world']);
    expect(wrapText('aaaaaaaaaa', 4, m)).toEqual(['aaaa', 'aaaa', 'aa']);
    expect(wrapText('こんにちは', 3, m)).toEqual(['こんに', 'ちは']);
    expect(wrapText('', 5, m)).toEqual(['']);
  });
});

describe('item animations', () => {
  it('reads where the looping symbols of an item stand', () => {
    const head = Array.from({ length: 41 }, (_, i) => ({ 1: '1', 4: '2', 5: '1', 18: '65' })[i] ?? '0');
    const info = parseInteriorInfo([...head, '2', 'a.png', 'b.png', '2', '0', '1', '43.0', '101.0', '8', '0', '0', '3', '0', '57.5', '101.0', '13', '0', '0', '1', '3', '1', '130', '64', '1', '0', '1', ''].join(';'))!;
    expect(info.plays).toEqual([{ dir: 3, depth: 1, x: 130, y: 64, symbol: 'IA_1' }]); // a fish in a water tile
    expect(info.anis).toEqual([
      { dir: 0, depth: 1, x: 43, y: 101, symbol: 'IA_8' },
      { dir: 3, depth: 0, x: 57.5, y: 101, symbol: 'IA_13' },
    ]);
  });

  it('reads where a button over an item stands', () => {
    const spot = '1;90;100;90;69;91;68;90;101;0;0;0;';
    const item = (version: number, rest: string) => parseInteriorInfo(`0;1;${version};128;2;2;${'0;'.repeat(35)}0;0;0;${rest}`)!.icon;
    expect(item(3, spot)).toEqual([{ x: 90, y: 100 }, { x: 90, y: 69 }, { x: 91, y: 68 }, { x: 90, y: 101 }]);
    expect(item(3, '0;0;0;0;')).toBeNull();
    expect(item(0, spot)).toBeNull(); // older files end before it
  });

  it('reads wallpaper strip count from field 17 and clamps invalid values to 1', () => {
    const wall = (n: number) =>
      parseInteriorInfo(Array.from({ length: 44 }, (_, i) => ({ 4: '2', 5: '7', 17: String(n), 18: '65' })[i] ?? '0').join(';'), 14)!.wallStrips;
    expect(wall(1)).toBe(1);
    expect(wall(2)).toBe(2);
    expect(wall(3)).toBe(3);
    expect(wall(0)).toBe(1);
    expect(wall(4)).toBe(1);
  });
});
