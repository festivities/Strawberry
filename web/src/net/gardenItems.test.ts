import { describe, expect, it } from 'vitest';
import { decodeBag, decodeButler, decodeCraftTheme } from './gardenItems';
import { decodeChiefButler } from './gardenWs';
import { pbBytes, pbConcat, pbString, pbVarint } from './proto';

const asset = (id: number, name: string) => pbConcat(pbVarint(1, id), pbString(3, name), pbString(6, `garden01/items/item${id}.png`));

describe('garden item messages', () => {
  it('joins Bag stacks to their item records', () => {
    const body = pbConcat(
      pbVarint(1, 1),
      pbBytes(2, pbConcat(pbVarint(1, 110000), pbVarint(2, 110000), pbVarint(4, 9))),
      pbBytes(2, pbConcat(pbVarint(1, 5), pbVarint(2, 5), pbVarint(4, 1))), // no record: nothing to show
      pbBytes(3, asset(110000, 'Pond Minnow')),
    );
    expect(decodeBag(body)).toMatchObject([{ id: 110000, name: 'Pond Minnow', count: 9 }]);
  });

  it('reads material and clothes designs with their blueprint price', () => {
    const material = pbConcat(pbVarint(1, 7), pbBytes(4, pbVarint(1, 0)), pbVarint(5, 410000), pbVarint(7, 1), pbVarint(8, 5));
    const locked = pbConcat(pbVarint(1, 1), pbVarint(2, 15));
    const item = pbConcat(pbString(1, 'CUAH00001'), pbString(4, 'Pond Charm Hat'));
    const clothes = pbConcat(pbVarint(1, 8), pbBytes(4, locked), pbBytes(5, pbBytes(1, item)), pbVarint(7, 20));
    const body = pbConcat(pbBytes(2, pbBytes(5, material)), pbBytes(3, pbBytes(2, clothes)), pbBytes(4, asset(410000, 'Pond Charm')));
    expect(decodeCraftTheme(body)).toMatchObject([
      { id: 7, clothes: false, product: 'Pond Charm', blueprint: 0, enough: true, stamina: 5 },
      { id: 8, clothes: true, product: 'Pond Charm Hat', code: 'CUAH00001', blueprint: 15, enough: false, stamina: 20 },
    ]);
  });

  it('reads a butler card and the chief standing in the Garden', () => {
    const info = pbConcat(
      pbVarint(1, 2),
      pbString(2, 'Ian'),
      pbVarint(3, 1),
      pbVarint(4, 1),
      pbBytes(5, pbConcat(pbString(3, 'cherry/butler/2.png'), pbVarint(4, 3), pbBytes(5, pbVarint(1, 224400001)))),
      pbBytes(6, pbVarint(6, 86400)),
      pbBytes(7, pbConcat(pbVarint(1, 2100), pbVarint(2, 1000))),
    );
    expect(decodeButler(pbConcat(pbBytes(1, info), pbVarint(4, 5)))).toMatchObject({ id: 2, name: 'Ian', chief: true, remain: 86400, gathering: 'done' });
    expect(decodeChiefButler(info)).toMatchObject({ name: 'Ian', gender: 'MALE', skin: '3', px: 2100, py: 1000, items: [{ itemCode: 'CUHA00001' }] });
    expect(decodeChiefButler(null)).toBeNull();
  });
});
