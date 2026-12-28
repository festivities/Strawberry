import { expect, it } from 'vitest';
import { pbBytes, pbConcat, pbString, pbVarint } from './proto';
import { decodeDetail, plural } from './treasure';

it('writes counted names as a player reads them', () => {
  expect(plural('+1 Jewel(s)')).toBe('+1 Jewel');
  expect(plural('+10 Ranking Point(s)')).toBe('+10 Ranking Points');
  expect(plural('Jewel Carriage(s)')).toBe('Jewel Carriages');
});

it('reads only the part a square sends', () => {
  const reward = pbConcat(pbBytes(2, pbConcat(pbVarint(1, 10), pbVarint(4, 5))), pbString(5, '+5 Jewels'));
  const coin = decodeDetail(pbConcat(pbBytes(1, reward), pbBytes(3, pbVarint(1, 1))))!;
  expect(coin).toMatchObject({ text: '+5 Jewels', coins: 5, exchange: null, trap: null, broom: null, game: null });

  const row = (id: number) => pbBytes(2, pbConcat(pbVarint(1, id), pbVarint(2, 0)));
  expect(decodeDetail(pbBytes(10, pbConcat(pbVarint(1, 1), row(4), row(18))))!.broom).toEqual([4, 18]);

  const game = pbConcat(pbVarint(1, 1), pbVarint(2, 300), pbVarint(3, 20), pbVarint(4, 1), pbVarint(4, 2), pbVarint(4, 3), pbVarint(7, 20));
  expect(decodeDetail(pbBytes(11, game))!.game).toEqual({ most: 20, multiples: [1, 2, 3] });
  expect(decodeDetail(null)).toBeNull();
});
