import { describe, expect, it } from 'vitest';
import { buildRoomSavePayload, type RoomLayoutData, type RoomPlacedItem } from '../net/roomApi';
import type { InteriorInfo } from './interior';
import { anchor, canTurn, fit, moveTo, pile, placed, saveProblem, spot, turn, type InfoOf } from './roomEdit';

const info = (sizeX: number, sizeY: number, more: Partial<InteriorInfo> = {}) => ({ sizeX, sizeY, height: 60, tall: 2, top: 0, small: false, turns: 4, ...more }) as InteriorInfo;
const INFO: Record<string, InteriorInfo> = {
  RUTA1: info(2, 3, { top: 60 }),
  RUFD1: info(1, 1, { small: true }),
  RUCH1: info(1, 1),
  RUTD1: info(2, 2),
  RUWI1: info(2, 2),
  RUDO1: info(2, 4),
  RUAB1: info(1, 1, { small: true, turns: 2 }),
};
const infoOf: InfoOf = (p) => INFO[p.cd] ?? null;
const item = (seq: string, cd: string, x: number, y: number, more: Partial<RoomPlacedItem> = {}): RoomPlacedItem => ({ seq, cd, direction: 'FL', x, y, z: 0, layer: 'item', ...more });
const room = (...items: RoomPlacedItem[]): RoomLayoutData => ({
  groundLevel: 'LEVEL_1',
  tileSize: 12,
  floor: { seq: '0', cd: 'RUTI1', type: 'floorTile' },
  wall: { seq: '0', cd: 'RUWA1', type: 'wallTile' },
  floorItem: items.filter((i) => i.layer === 'floor'),
  wallItem: items.filter((i) => i.layer === 'wall'),
  item: items.filter((i) => i.layer === 'item'),
});

describe('Room Deco', () => {
  it('leaves a thing where it is when its own anchor is dragged nowhere', () => {
    const l = room(
      item('1', 'RUTA1', 4, 5),
      item('2', 'RUFD1', 1, 2, { on: '1', z: 2 }),
      item('3', 'RUWI1', 6, 0, { layer: 'wall', z: 5 }),
      item('4', 'RUWI1', 0, 3, { layer: 'wall', z: 4, direction: 'FR' }),
    );
    for (const seq of ['1', '2', '3', '4']) {
      const p = placed(l, seq)!;
      const before = { ...p };
      moveTo(l, p, anchor(l, p, infoOf), infoOf);
      expect(p).toEqual(before);
    }
  });

  it('puts small things on a table, big ones on the floor below', () => {
    const l = room(item('1', 'RUTA1', 4, 5), item('2', 'RUFD1', 9, 9), item('3', 'RUCH1', 9, 8));
    const top = anchor(l, item('x', 'RUFD1', 1, 2, { on: '1' }), infoOf);
    moveTo(l, placed(l, '2')!, top, infoOf);
    expect(placed(l, '2')).toMatchObject({ on: '1', x: 1, y: 2, z: 2 });
    expect(spot(l, placed(l, '2')!, infoOf)).toEqual({ x: 5, y: 7, lift: 60 });
    moveTo(l, placed(l, '3')!, top, infoOf);
    expect(placed(l, '3')!.on).toBeUndefined();
    expect(pile(l, '1')).toEqual(['1', '2']);
  });

  it('tells a taken spot from one outside the room', () => {
    const l = room(item('1', 'RUTA1', 4, 5), item('2', 'RUCH1', 5, 7), item('3', 'RUTD1', 4, 5, { layer: 'floor' }));
    expect(fit(l, placed(l, '2')!, infoOf)).toMatchObject({ ok: false, outside: false });
    expect(fit(l, placed(l, '3')!, infoOf).ok).toBe(true); // a rug goes under a table
    placed(l, '2')!.x = 12;
    expect(fit(l, placed(l, '2')!, infoOf)).toMatchObject({ ok: false, outside: true });
    const wall = room(item('1', 'RUWI1', 3, 0, { layer: 'wall', z: 6 }), item('2', 'RUWI1', 0, 3, { layer: 'wall', z: 6, direction: 'FR' }));
    expect(fit(wall, wall.wallItem[0], infoOf).ok).toBe(true);
    wall.wallItem[0].z = 7;
    expect(fit(wall, wall.wallItem[0], infoOf).outside).toBe(true);
  });

  it('turns through the directions the item has, with what stands on it', () => {
    const l = room(item('1', 'RUTA1', 4, 5), item('2', 'RUAB1', 1, 2, { on: '1' }));
    turn(l, placed(l, '1')!, infoOf);
    expect(placed(l, '1')!.direction).toBe('FR');
    expect(placed(l, '2')).toMatchObject({ x: 2, y: 1, direction: 'FR' });
    expect(fit(l, placed(l, '2')!, infoOf).ok).toBe(true);
    turn(l, placed(l, '1')!, infoOf);
    expect([placed(l, '1')!.direction, placed(l, '2')!.direction]).toEqual(['BR', 'FL']);
    expect(canTurn(item('9', 'RUWI1', 0, 0, { layer: 'wall' }), infoOf)).toBe(false);
  });

  it('sends what stands on a table with it', () => {
    const before = room(item('1', 'RUTA1', 4, 5), item('2', 'RUFD1', 1, 2, { on: '1', z: 2 }), item('3', 'RUFD1', 0, 0));
    const after = structuredClone(before);
    after.item[0].x = 6;
    expect(buildRoomSavePayload(before, after).modifiedItems).toEqual([{ seq: 1, cd: 'RUTA1', x: 6, y: 5, z: 0, direction: 'FL', superpose: { seq: [2] } }]);
    after.item[0].x = 4;
    Object.assign(after.item[2], { on: '1', z: 2 });
    expect(buildRoomSavePayload(before, after).modifiedItems.map((r) => [r.seq, r.superpose?.seq])).toEqual([[1, [2, 3]], [3, undefined]]);
  });

  it('wants a door and a diary on the first floor, and neither above', () => {
    const l = room(item('1', 'RUDO1', 2, 0, { layer: 'wall', z: 3 }));
    expect(saveProblem(l, infoOf)).toContain('1 diary');
    l.item.push(item('2', 'RUAB1', 1, 1));
    expect(saveProblem(l, infoOf)).toBe('');
    l.groundLevel = 'LEVEL_2';
    expect(saveProblem(l, infoOf)).toContain('only on the first floor');
  });
});
