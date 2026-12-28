import { expect, it } from 'vitest';
import { interiorSeat, parseInteriorInfo } from './interior';

// The Garden bench (GUBH00002): 5 x 2 tiles, seat point (150, 108) from its upper left corner.
const BENCH = '0;0;3;0;5;2;2;0;0;1;0;2;2;2;2;2;0;0;64;58;0;0;61;27;0;0;27;0;0;0;0;0;0;0;0;5;150;108;0;0;0;0;0;0';

it('seats an avatar on a chair and leaves other objects alone', () => {
  const bench = parseInteriorInfo(BENCH)!;
  expect(bench).toMatchObject({ seat: { x: 150, y: 108 }, height: 60, replaced: false });
  expect(interiorSeat(bench, 3, 0, 0)).toEqual({ px: 60, py: -18 });
  const f = BENCH.split(';');
  f[35] = '1';
  f[40] = '3';
  const other = parseInteriorInfo(f.join(';'))!;
  expect(other.replaced).toBe(true);
  expect(interiorSeat(other, 3, 0, 0)).toBeNull();
});
