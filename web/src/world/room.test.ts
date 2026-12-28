import { describe, expect, it } from 'vitest';
import {
  buildRoomSavePayload,
  itemRoomLayer,
  nextRoomDir,
  type RoomLayoutData,
} from '../net/roomApi';
import {
  decodePartyMove,
  decodePartyPlayer,
  encodePartyMove,
  roomPxToTile,
  roomTileToPx,
} from '../net/roomPartyWs';
import { pbBytes, pbConcat, pbString, pbVarint } from '../net/proto';

describe('My Room projection, layer rules, and save delta', () => {
  it('matches Cherry partyTilePx 1:1 and inverts cleanly', () => {
    expect(roomTileToPx(8, 4, 12)).toEqual({ px: 640, py: 220 });
    expect(roomTileToPx(0, 0, 12)).toEqual({ px: 480, py: 460 });
    const inv = roomPxToTile(640, 220, 12);
    expect(inv.tx).toBeCloseTo(8, 5);
    expect(inv.ty).toBeCloseTo(4, 5);
  });

  it('classifies floor/wall/item layers and cycles directions', () => {
    expect(itemRoomLayer('RUTD003K2')).toBe('floor');
    expect(itemRoomLayer('RUDO0002Z')).toBe('wall');
    expect(itemRoomLayer('RUWD0000S')).toBe('wall');
    expect(itemRoomLayer('RUCH0011X')).toBe('item');
    expect(nextRoomDir('FR')).toBe('FL');
    expect(nextRoomDir('BR')).toBe('FR');
  });

  it('builds minimal Cherry /v4/room/save/new deltas', () => {
    const orig: RoomLayoutData = {
      groundLevel: 'LEVEL_1',
      tileSize: 12,
      floor: { seq: '10', cd: 'RUTI000EW', type: 'floorTile' },
      wall: { seq: '11', cd: 'RUWA000HR', type: 'wallTile' },
      floorItem: [],
      wallItem: [{ seq: '20', cd: 'RUDO0002Z', direction: 'FL', x: 5, y: 0, z: 3, layer: 'wall' }],
      item: [
        { seq: '21', cd: 'RUAB00002', direction: 'FR', x: 2, y: 2, z: 0, layer: 'item' },
        { seq: '22', cd: 'RUCH0011X', direction: 'FR', x: 6, y: 6, z: 0, layer: 'item' },
      ],
    };
    const draft: RoomLayoutData = {
      ...orig,
      floor: { seq: '12', cd: 'RUTI0007H', type: 'floorTile' },
      wallItem: [...orig.wallItem],
      item: [
        { seq: '21', cd: 'RUAB00002', direction: 'FL', x: 3, y: 2, z: 0, layer: 'item' },
        { seq: '23', cd: 'RUTA0004S', direction: 'FR', x: 7, y: 5, z: 0, layer: 'item' },
      ],
    };

    const delta = buildRoomSavePayload(orig, draft);
    expect(delta.groundLevel).toBe('LEVEL_1');
    expect(delta.deleteItems).toEqual([22]);
    expect(delta.modifiedItems).toEqual([
      { seq: 21, cd: 'RUAB00002', x: 3, y: 2, z: 0, direction: 'FL' },
    ]);
    expect(delta.additionItems).toEqual([
      { seq: 12, cd: 'RUTI0007H' },
      { seq: 23, cd: 'RUTA0004S', x: 7, y: 5, z: 0, direction: 'FR' },
    ]);
  });
});

describe('Room Party Agent 4 protobuf codecs', () => {
  it('round-trips _player_move and decodes PlayerInfo', () => {
    const mvBytes = encodePartyMove({
      curX: 640,
      curY: 220,
      targetX: 680,
      targetY: 200,
      dir: 1,
      action: 2,
    });
    expect(decodePartyMove(mvBytes)).toEqual({
      curX: 640,
      curY: 220,
      targetX: 680,
      targetY: 200,
      dir: 1,
      action: 2,
    });

    const av = pbConcat(
      pbString(1, '11'),
      pbString(3, 'Peach'),
      pbString(4, 'FEMALE'),
      pbBytes(5, pbString(1, 'CUHA0003L')),
      pbString(10, '2'),
      pbString(12, 'cherry/badge/star.png'),
    );
    const p = pbConcat(pbVarint(1, 11), pbBytes(2, av), pbBytes(3, mvBytes));
    expect(decodePartyPlayer(p)).toEqual({
      aid: '11',
      name: 'Peach',
      gender: 'FEMALE',
      skin: '2',
      badgeIcon: 'cherry/badge/star.png',
      itemCodes: ['CUHA0003L'],
      move: { curX: 640, curY: 220, targetX: 680, targetY: 200, dir: 1, action: 2 },
    });
  });
});
