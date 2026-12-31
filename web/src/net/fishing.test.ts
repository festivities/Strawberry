import { describe, expect, it } from 'vitest';
import { pressResult } from '../ui/fishing';
import { decodeCatch, decodeExchange, decodeSquareNpcs, NPC_FISHING_SPOT } from './fishing';
import { pbBytes, pbConcat, pbString, pbVarint } from './proto';

describe('Square fishing', () => {
  it('loses the fish on an early or a late press', () => {
    const cast = { wait: 3000, hook: 2000, rare: false };
    expect([0, 3000, 3001, 5000, 5001].map((at) => pressResult(cast, at))).toEqual(['early', 'early', 'hit', 'hit', 'late']);
  });

  it('reads the spots of a Square', () => {
    const spot = pbConcat(
      pbVarint(1, 7),
      pbBytes(2, pbConcat(pbBytes(1, pbVarint(1, NPC_FISHING_SPOT)), pbVarint(5, 120401834))),
      pbVarint(10, 5000),
      pbVarint(11, 2880),
    );
    expect(decodeSquareNpcs(pbBytes(1, pbBytes(2, spot)))).toEqual([
      {
        serial: 7,
        kind: NPC_FISHING_SPOT,
        interiorId: 120401834,
        px: 5000,
        py: 2880,
        event: 0,
        tellusEventId: 0,
        tellusEventValues: [],
      },
    ]);
    expect(decodeSquareNpcs(null)).toEqual([]);
  });

  it('reads a catch, and the offer after a lost rare fish', () => {
    const got = decodeCatch(pbConcat(pbVarint(1, 10), pbVarint(2, 393220), pbVarint(4, 5), pbString(7, 'Loach +5 Gems'), pbVarint(8, 1), pbString(9, 'a.png')));
    expect(got).toMatchObject({ caught: true, gems: 5, name: 'Loach +5 Gems', level: 1, image: 'a.png', baitGone: false, retry: 0 });
    const lost = decodeCatch(pbConcat(pbVarint(2, 0), pbVarint(17, 1), pbVarint(23, 1), pbBytes(31, pbConcat(pbVarint(1, 1), pbVarint(2, 1250)))));
    expect(lost).toMatchObject({ caught: false, baitGone: true, retry: 1250 });
  });

  it('reads the Boss Coin exchange', () => {
    const row = pbConcat(pbVarint(1, 1001), pbVarint(5, 3), pbVarint(7, 30), pbBytes(12, pbConcat(pbString(3, 'CUON00059'), pbString(9, 'Dress'))));
    const cost = (type: number, n: number) => pbBytes(2, pbConcat(pbVarint(1, type), pbVarint(2, n)));
    const body = pbConcat(pbBytes(1, pbConcat(pbVarint(1, 1), pbString(6, 'Exchange'), pbString(7, 'Trade'), pbBytes(5, row))), cost(3, 17), cost(2, 500));
    expect(decodeExchange(body)).toEqual({ title: 'Exchange', text: 'Trade', coins: 17, trades: [{ id: 1001, price: 30, code: 'CUON00059', name: 'Dress' }] });
  });
});
